#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
runtime="$PWD/.sam2-runtime"
model="$runtime/models/sam2.1_hiera_tiny.pt"
app_python="${APLUS_PYTHON:-../../../../电商工作台-A线/backend/.venv/bin/python}"
if [[ ! -x "$app_python" ]]; then
  app_python="$PWD/.venv/bin/python"
fi
if [[ ! -x "$app_python" ]]; then
  echo '找不到工作台的 Python。请用 APLUS_PYTHON 指定运行 A+ 后端的 Python，再打开安装程序。' >&2
  exit 1
fi
export SAM2_BUILD_CUDA=0
echo '即将为此工作台安装独立的 PyTorch、Meta SAM 2 和 156 MB 的官方 Tiny 权重。图片在本机处理。'
mkdir -p "$runtime/models"
"$app_python" -m venv "$runtime/venv"
runner="$runtime/venv/bin/python"
"$runner" -m pip install --disable-pip-version-check 'setuptools<81' wheel 'torch==2.6.0' 'torchvision==0.21.0'
"$runner" -m pip install --disable-pip-version-check --no-build-isolation 'git+https://github.com/facebookresearch/sam2.git@2b90b9f5ceec907a1c18123530e92e794ad901a4'

checksum=7402e0d864fa82708a20fbd15bc84245c2f26dff0eb43a4b5b93452deb34be69
verified() { [[ -f "$1" ]] && echo "$checksum  $1" | shasum -a 256 -c - >/dev/null 2>&1; }
if ! verified "$model"; then
  pending="$(mktemp "$runtime/models/sam2.XXXXXXXX")"
  trap 'rm -f "$pending"' EXIT
  if [[ -n "${SAM2_CHECKPOINT:-}" ]] && verified "$SAM2_CHECKPOINT"; then
    cp "$SAM2_CHECKPOINT" "$pending"
  elif ! curl -fL --retry 2 --connect-timeout 10 'https://dl.fbaipublicfiles.com/segment_anything_2/092824/sam2.1_hiera_tiny.pt' -o "$pending"; then
    curl -fL --retry 2 --connect-timeout 10 'https://huggingface.co/facebook/sam2.1-hiera-tiny/resolve/main/sam2.1_hiera_tiny.pt' -o "$pending"
  fi
  if ! verified "$pending"; then echo '下载未通过官方权重 SHA-256 校验，请联网后重试。' >&2; exit 1; fi
  mv "$pending" "$model"
fi
SAM2_CHECKPOINT="$model" "$app_python" - <<'PY'
from app.services.sam2_mask import segmenter
status = segmenter.status()
print(status["message"])
if not status["available"]:
    raise SystemExit(1)
PY
echo '安装完成。回到 A+ 商品蒙版，重新打开即可用前景点和背景点调整。'
