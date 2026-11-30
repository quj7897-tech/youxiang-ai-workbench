from types import SimpleNamespace

import pytest
from PIL import Image, ImageDraw

from app.services.mask_candidates import edge_opacity, recover_fragmented_mask
from app.services.mask_edges import refine_selection

np = pytest.importorskip("numpy", reason="可选 SAM 2 推理依赖未安装")


def rectangle(mode, size, fill, bounds, inside):
    image = Image.new(mode, size, fill)
    ImageDraw.Draw(image).rectangle(bounds, inside)
    return image


def test_distinct_photo_edge_restores_a_missed_strip():
    bounds = (30, 18, 155, 82)
    photo = rectangle("RGBA", (200, 100), (235, 239, 241, 255), bounds, (32, 46, 54, 255))
    target = rectangle("L", photo.size, 0, bounds, 255)
    rough = rectangle("L", photo.size, 0, (31, 19, 154, 81), 255)
    result = refine_selection(photo, rough, [])
    expected = np.asarray(target, dtype=float)
    assert np.abs(np.asarray(result) - expected).sum() < np.abs(np.asarray(rough) - expected).sum()
    assert result.getpixel((80, 40)) == 255 and result.getpixel((9, 50)) == 0


def test_ambiguous_color_and_explicit_negative_keep_original_selection():
    rough = rectangle("L", (180, 110), 0, (30, 20, 150, 90), 255)
    opaque = Image.new("RGBA", rough.size, (70, 72, 75, 255))
    assert refine_selection(opaque, rough, []).tobytes() == rough.tobytes()
    asset = opaque.copy()
    asset.putalpha(rectangle("L", asset.size, 0, (29, 20, 150, 90), 255))
    negative = SimpleNamespace(x=29 / 179, y=56 / 109, label=0)
    assert refine_selection(asset, rough, [negative]).getpixel((29, 56)) == 0


def test_soft_logits_only_affect_the_contour_and_zero_is_background():
    logits = np.full((20, 20), -.2, dtype=np.float32)
    logits[4:16, 4:16] = .2
    logits[4, 4] = 0
    mask = np.asarray(edge_opacity(logits))
    assert mask[10, 10] == 255 and mask[0, 0] == 0
    assert mask[4, 4] <= 127 and 128 <= mask[4, 8] < 255


def test_existing_transparency_partial_selection_is_never_expanded():
    photo = Image.new("RGBA", (160, 100), (33, 37, 45, 0))
    for start in (10, 90):
        ImageDraw.Draw(photo).rectangle((start, 20, start+60, 80), (33, 37, 45, 255))
    logits = np.full((100, 160), -4., dtype=np.float32)
    logits[20:81, 10:71] = 4
    logits[22:79:3, 13:69:3] = -1
    points = np.array([[20, 35], [55, 60], [120, 60]])
    result = recover_fragmented_mask(None, photo, logits, .92, points, np.array([1, 1, 0]))
    assert result is logits
