"""Recover fragmented subjects only when another SAM prediction and the photo agree."""
from PIL import Image, ImageFilter


def _outline(mask):
    import numpy as np
    solid = np.asarray(mask) >= 128
    occupied = np.asarray(mask.filter(ImageFilter.BoxBlur(5))) > 160
    holes = np.count_nonzero(occupied & ~solid) / max(1, solid.sum())
    return solid, holes


def recover_fragmented_mask(predictor, photo, logits, initial_score, coords, labels):
    """Use the initial mask to prompt a bounded second decode of the same embedding."""
    import numpy as np
    if np.count_nonzero(labels == 1) < 2:
        return logits
    coarse = Image.fromarray((logits > 0).astype("uint8") * 255)
    bounds = coarse.getbbox()
    if not bounds:
        return logits
    width, height = coarse.size
    reduced = coarse.copy()
    reduced.thumbnail((900, 900), Image.Resampling.BOX)
    original, roughness = _outline(reduced)
    if roughness < .008:
        return logits
    # A partial selection on transparent artwork may be deliberate.
    if photo.getchannel("A").getextrema()[0] < 255:
        asset = np.asarray(photo.getchannel("A").resize(reduced.size, Image.Resampling.BOX)) >= 128
        if (original & asset).sum() < .93 * asset.sum():
            return logits
    # A tight set of clicks can explicitly refer to just a logo or one component.
    spread = np.ptp(coords[labels == 1], axis=0)
    span = np.maximum([bounds[2] - bounds[0], bounds[3] - bounds[1]], 1)
    if np.max(spread / span) < .32:
        return logits
    margin = np.array([width, height, width, height]) * .035
    box = np.clip(bounds + margin * [-1, -1, 1, 1], 0, [width-1, height-1, width-1, height-1])
    candidates, scores, _ = predictor.predict(point_coords=coords, point_labels=labels, box=box,
                                               multimask_output=True, return_logits=True)
    sample = np.asarray(photo.resize(reduced.size, Image.Resampling.BILINEAR).convert("RGB"),
                        dtype=np.int32) // 32
    colors = sample[:, :, 0] * 64 + sample[:, :, 1] * 8 + sample[:, :, 2]
    foreground = np.bincount(colors[original], minlength=512) / original.sum()
    for index in np.argsort(scores)[::-1]:
        candidate = candidates[index]
        if scores[index] < max(.78, initial_score - .09):
            continue
        at_clicks = candidate[np.rint(coords[:, 1]).astype(int), np.rint(coords[:, 0]).astype(int)] > 0
        if np.any(at_clicks != labels):
            continue
        thumb = Image.fromarray((candidate > 0).astype("uint8") * 255).resize(reduced.size, Image.Resampling.BOX)
        solid, new_roughness = _outline(thumb)
        retained = (solid & original).sum() / original.sum()
        added = solid & ~original
        gain = added.sum() / original.sum()
        if retained < .97 or not (.002 < gain < .28) or new_roughness > .6 * roughness:
            continue
        # Holes in a net, handle or frame often show the same colors as the
        # outside. Do not replace the original when the added pixels look like
        # that background. This also avoids accepting nearby studio props.
        ring = (np.asarray(thumb.filter(ImageFilter.BoxBlur(9))) > 5) & ~solid
        if not ring.any():
            continue
        background = np.bincount(colors[ring], minlength=512) / ring.sum()
        plausible = foreground[colors[added]] > .7 * background[colors[added]]
        if plausible.mean() >= .68:
            return candidate
    return logits


def edge_opacity(logits):
    """Use near-zero logits as antialiasing only where the hard mask changes side."""
    import numpy as np
    inside = logits > 0
    hard = Image.fromarray(inside.astype("uint8") * 255)
    neighborhood = np.asarray(hard.filter(ImageFilter.BoxBlur(2)))
    edge = (neighborhood > 0) & (neighborhood < 255)
    soft = np.rint(255 * np.clip(.5 + .75 * logits, 0, 1))
    soft = np.where(inside, np.maximum(soft, 128), np.minimum(soft, 127))
    return Image.fromarray(np.where(edge, soft, np.asarray(hard)).astype("uint8"))
