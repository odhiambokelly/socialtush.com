Real-ESRGAN "general v3" models (SRVGGNetCompact, 4x) by Xintao Wang et al., BSD-3-Clause (see LICENSE-Real-ESRGAN.txt).
Source weights: https://github.com/xinntao/Real-ESRGAN/releases/tag/v0.2.5.0 (realesr-general-x4v3.pth, realesr-general-wdn-x4v3.pth)
Converted to ONNX by SocialTush without changes to the network:
  esrgan-x4v3-denoise-high.onnx   = realesr-general-x4v3 (strong noise reduction)
  esrgan-x4v3-denoise-low.onnx    = realesr-general-wdn-x4v3 (weak noise reduction, keeps fine grain)
  esrgan-x4v3-denoise-medium.onnx = 50/50 weight interpolation of the two (Real-ESRGAN's --denoise_strength 0.5 method)
