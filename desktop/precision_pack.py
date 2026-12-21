"""Install the optional offline recognition and matting pack for the local host.

Run from regular CPython 3.12 after prepare.py. No media or project files
are involved. Inference uses only the validated local weights and queries.
"""
from argparse import ArgumentParser
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
RUNTIME = HERE/'runtime'
DEST = RUNTIME/'precision'
CACHE = HERE/'.build/packages/precision'
PYTHON = RUNTIME/'python/python.exe'
REQUIRE = HERE/'precision-requirements.txt'
REVISIONS = {
    'siglip': ('google/siglip2-base-patch16-224','75de2d55ec2d0b4efc50b3e9ad70dba96a7b2fa2'),
    'matte': ('hustvl/vitmatte-small-composition-1k','6a58ad7646403c1df626fbd746900aec7361ea1d'),
    'fcn': ('onnx-community/BiRefNet_lite-ONNX','de15b22ba131738a16dff04aab8bdf8dc32e3ac1')
}
DOWNLOADS = {
    'siglip-config.json': 'fe8b5fe6d5734360678fd71c11c21e1ea3364bd8598d34295d9206335973ffd7',
    'siglip-model.safetensors': '612923381c76ec5a9bed335d1c48827e3f2e506ac31b044b63b2031fadee6a0b',
    'siglip-tokenizer.model': '61a7b147390c64585d6c3543dd6fc636906c9af3865a5548f27f31aee1d4c8e2',
    'matte-config.json': 'ae1006f5a83227048b563b2e60709d4203e432b2276949ebef41a8cfeeeaf45f',
    'matte-model.safetensors': 'bda9289db1bb6762d978b42d1c62ae3f34daf7497171a347a1d09657efd788cb',
    'fcn-salient.onnx': '5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333'
}
OUTPUTS = ['objects/config.json','objects/model.safetensors','objects/queries.safetensors',
           'matte/config.json','matte/model.safetensors','salient.onnx']


def digest(path):
    h = sha256()
    with Path(path).open('rb') as src:
        for chunk in iter(lambda: src.read(1048576), b''):
            h.update(chunk)
    return h.hexdigest()


def file(name, offline):
    target = CACHE/name
    if not target.is_file():
        if offline:
            raise FileNotFoundError(target)
        group, path = name.split('-',1)
        repo, revision = REVISIONS[group]
        if group == 'fcn':
            path = 'onnx/model.onnx'
        tmp = target.with_suffix(target.suffix+'.part')
        subprocess.run(['curl.exe', '--fail', '--location', '--retry', '3', '--proto', '=https',
                        '--proto-redir', '=https', '--output', str(tmp),
                        f'https://huggingface.co/{repo}/resolve/{revision}/{path}'], check=True)
        if digest(tmp) != DOWNLOADS[name]:
            raise ValueError(f'{name} 下载不完整')
        tmp.replace(target)
    if digest(target) != DOWNLOADS[name]:
        raise ValueError(f'{name} 与固定版本不符')
    print(name, 'SHA-256 OK', flush=True)
    return target


def embedded(code, *paths):
    subprocess.run([str(PYTHON), '-B', '-X','utf8','-c',code, *map(str, paths)],
                   env={**os.environ,'HF_HUB_OFFLINE':'1','PYTORCH_JIT':'0'},check=True)


def check(pack=DEST):
    rows = json.loads((pack/'complete.txt').read_bytes())
    for name in OUTPUTS:
        if digest(pack/name) != rows[name]:
            raise ValueError(f'{name} 不完整，请重新准备精修包')
    embedded("""import sys, torch
from pathlib import Path
from object_appearance import enable, prompt_list
folder=Path(sys.argv[1])
enable(folder)
import onnxruntime, safetensors.torch
from transformers import SiglipVisionModel, VitMatteForImageMatting
bank=safetensors.torch.load_file(str(folder/'objects/queries.safetensors'))
assert tuple(bank['queries'].shape)==(len(prompt_list()),768)
print('OK  |  SigLIP 2, BiRefNet, ViTMatte  |  offline')
""", pack)


def install(offline):
    if DEST.exists():
        raise FileExistsError('已安装，请用 --check 核验。重新准备前请先备份旧精修包。')
    if not PYTHON.is_file():
        raise FileNotFoundError('请先运行 desktop/prepare.py')
    if sys.version_info[:2] != (3,12) or sys.platform != 'win32' or sys.maxsize < 2**32:
        raise RuntimeError('需要 64 位 Windows 版 CPython 3.12 和 pip')
    wheels = CACHE/'wheels'
    wheels.mkdir(parents=True,exist_ok=True)
    pip = [sys.executable,'-m','pip','--disable-pip-version-check']
    if not offline:
        subprocess.run(pip+['download','--only-binary=:all:','--no-deps','--dest',str(wheels),
                            '-r',str(REQUIRE)],check=True)
    with tempfile.TemporaryDirectory(dir=HERE,prefix='.staging-') as name:
        work = Path(name)
        pack, model = work/'precision',work/'siglip'
        for folder in (pack/'lib',pack/'matte',model):
            folder.mkdir(parents=True)
        for key in DOWNLOADS:
            group, short = key.split('-',1)
            path = file(key,offline)
            dest = model if group=='siglip' else pack if group=='fcn' else pack/'matte'
            shutil.copyfile(path,dest/short)
        subprocess.run(pip+['install','--no-index','--no-deps','--no-compile','--find-links',str(wheels),
                            '--target',str(pack/'lib'),'-r',str(REQUIRE)],check=True)
        embedded('from object_appearance import prepare_bank\nfrom pathlib import Path\n'
                 'import sys\nprepare_bank(Path(sys.argv[1]),Path(sys.argv[2]))',pack,model)
        manifest = {f:digest(pack/f) for f in OUTPUTS}
        (pack/'complete.txt').write_text(json.dumps(manifest,indent=2),encoding='ascii')
        check(pack)
        pack.rename(DEST)


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true',help='核验本地精修包，不下载')
    parser.add_argument('--offline', action='store_true',help='从已缓存的依赖组装')
    args = parser.parse_args()
    if args.check:
        check()
    else:
        install(args.offline)
