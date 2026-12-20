"""Build the local Windows runtime or check an existing offline installation.

Only setup (without --check or --offline) downloads dependencies. The media
worker has no installer, network fallback, or project-supplied code paths.
"""
import argparse
from hashlib import sha256
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
RUNTIME = HERE/'runtime'
CACHE = HERE/'.build'/'packages'
SAM = '2b90b9f5ceec907a1c18123530e92e794ad901a4'
CUTIE = 'ec5cdd4cf16f75c73ad785a2f96fb97dbad4125a'
ARCHIVES = {
    'sam2': 'fe93082a71a885a427894b1eab76341768781b6b58a298a0717e03862097d137',
    'cutie': '02cf1f40793fd8f2ee6b955c9c1053914277c0ff35a9a1939a0ab42b1b4d9077'
}
SAM_URL = 'https://dl.fbaipublicfiles.com/segment_anything_2/092824/'
MODELS = {
    'sam2.1_hiera_base_plus.pt': (SAM_URL+'sam2.1_hiera_base_plus.pt',
                                 'a2345aede8715ab1d5d31b4a509fb160c5a4af1970f199d9054ccfb746c004c5'),
    'sam2.1_hiera_large.pt': (SAM_URL+'sam2.1_hiera_large.pt',
                             '2647878d5dfa5098f2f8649825738a9345572bae2d4350a2468587ece47dd318'),
    'cutie-base-mega.pth': ('https://github.com/hkchengrex/Cutie/releases/download/v1.0/cutie-base-mega.pth',
                            '9c05402ee36d3a356fb72715d263ba7e1ea06ad3bada48c1306491792da43023')
}
PYTHON = ('https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip',
          '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3')
WEBVIEW = ('https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/'
           'microsoft.web.webview2.1.0.4402.50.nupkg',
           'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b')
WEB_FILES = ['lib/net462/Microsoft.Web.WebView2.Core.dll', 'lib/net462/Microsoft.Web.WebView2.WinForms.dll',
             'runtimes/win-x64/native/WebView2Loader.dll', 'LICENSE.txt', 'NOTICE.txt']


def verify(path, digest):
    h = sha256()
    with path.open('rb') as stream:
        while block := stream.read(1024**2):
            h.update(block)
    if h.hexdigest() != digest.lower():
        raise ValueError(f'{path.name} 校验失败，请重新准备此文件')
    print(path.name, 'SHA-256 OK', flush=True)


def fetch(name, url, offline, digest=None):
    path = CACHE/name
    if not path.is_file():
        if offline:
            raise FileNotFoundError(f'请在 {CACHE} 准备 {name}')
        tmp = path.with_suffix(path.suffix+'.part')
        subprocess.run(['curl.exe', '--fail', '--location', '--retry', '4', '--proto', '=https',
                        '--proto-redir', '=https', '--output', str(tmp), url], check=True)
        if digest:
            verify(tmp, digest)
        tmp.replace(path)
    if digest:
        verify(path, digest)
    return path


def project(root, repo, commit, package, offline):
    archive = fetch(package+'.zip', f'https://codeload.github.com/{repo}/zip/{commit}', offline, ARCHIVES[package])
    prefix = repo.split('/')[-1]+'-'+commit+'/'
    with zipfile.ZipFile(archive) as z:
        if z.comment.decode('ascii') != commit:
            raise ValueError(f'{package} 源码版本不匹配')
        for member in z.namelist():
            if not member.startswith(prefix) or member.endswith('/'):
                continue
            path = member[len(prefix):]
            if path == 'LICENSE':
                path = package+'/LICENSE'
            elif not path.startswith(package+'/') or not path.endswith(('.py', '.yaml', '.yml')):
                continue
            dest = (root/path).resolve()
            if not dest.is_relative_to((root/package).resolve()):
                raise ValueError('无效源码目录')
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(z.read(member))
    if not (root/package/'LICENSE').is_file():
        raise FileNotFoundError(f'缺少 {package} 许可证')


def check(runtime):
    for name, (_, digest) in MODELS.items():
        verify(runtime/'models'/name, digest)
    for entry in WEB_FILES:
        if not (runtime/'webview'/Path(entry).name).is_file():
            raise FileNotFoundError(entry)
    code = ('import sys, torch, cv2, numpy, sam2, cutie, engine, inference, background; '
            'from sam2.sam2_image_predictor import SAM2ImagePredictor; '
            'from cutie.inference.inference_core import InferenceCore; '
            'print(sys.version.split()[0], torch.__version__, cv2.__version__, '
            'torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU")')
    subprocess.run([str(runtime/'python/python.exe'), '-B', '-X', 'utf8', '-c', code],
                   env={**os.environ, 'PYTORCH_JIT': '0', 'HF_HUB_OFFLINE': '1'}, check=True)


def install(offline):
    if RUNTIME.exists():
        raise FileExistsError('已安装 runtime，请先执行 --check。重新安装时请自行将旧目录移出保留。')
    if sys.version_info[:2] != (3, 12) or sys.maxsize < 2**32 or sys.platform != 'win32':
        raise RuntimeError('准备运行库需要 64 位 Windows 版 CPython 3.12 和 pip')
    CACHE.mkdir(parents=True, exist_ok=True)
    wheels = CACHE/'wheels'
    wheels.mkdir(exist_ok=True)
    base = [sys.executable, '-m', 'pip', '--disable-pip-version-check']
    if not offline:
        for index, packages in [
            ('https://download.pytorch.org/whl/cu126', ['torch==2.7.1+cu126', 'torchvision==0.22.1+cu126']),
            ('https://pypi.org/simple', ['-r', str(HERE/'requirements.txt')])
        ]:
            subprocess.run(base+['wheel', '--wheel-dir', str(wheels), '--no-deps', '--index-url', index]+packages, check=True)
    # A failed setup never replaces an installed runtime. Keep the staging
    # directory at the same depth so the relative interpreter paths work.
    with tempfile.TemporaryDirectory(dir=HERE, prefix='.staging-') as name:
        work = Path(name)
        for folder in ('python', 'webview', 'lib', 'models'):
            (work/folder).mkdir()
        with zipfile.ZipFile(fetch('python.zip', PYTHON[0], offline, PYTHON[1])) as z:
            z.extractall(work/'python')
        (work/'python/python312._pth').write_text('python312.zip\n.\n..\\lib\n..\\..\\..\\research\\subject\n', encoding='ascii')
        with zipfile.ZipFile(fetch('webview.zip', WEBVIEW[0], offline, WEBVIEW[1])) as z:
            for entry in WEB_FILES:
                (work/'webview'/Path(entry).name).write_bytes(z.read(entry))
        subprocess.run(base+['install', '--no-index', '--no-deps', '--no-compile', '--find-links', str(wheels),
                             '--target', str(work/'lib'), '-r', str(HERE/'requirements.txt'),
                             'torch==2.7.1+cu126', 'torchvision==0.22.1+cu126'], check=True)
        project(work/'lib', 'facebookresearch/sam2', SAM, 'sam2', offline)
        project(work/'lib', 'hkchengrex/Cutie', CUTIE, 'cutie', offline)
        for model, (url, digest) in MODELS.items():
            shutil.copyfile(fetch(model, url, offline, digest), work/'models'/model)
        check(work)
        work.rename(RUNTIME)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='校验本机已有运行库，不下载')
    parser.add_argument('--offline', action='store_true', help='只使用本地安装包')
    args = parser.parse_args()
    if args.check:
        check(RUNTIME)
    else:
        install(args.offline)
