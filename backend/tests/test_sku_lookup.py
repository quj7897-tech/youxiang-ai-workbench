import io

from PIL import Image


def test_lookup_uses_the_full_literal_number_and_returns_all_images(client):
    picture = io.BytesIO()
    Image.new("RGB", (8, 8)).save(picture, format="PNG")

    def upload(number, filenames):
        response = client.post(
            "/api/asset-groups",
            data={"number": number, "name": "SKU_%"},
            files=[("files", (filename, picture.getvalue(), "image/png")) for filename in filenames],
        )
        assert response.status_code == 201

    upload("SKU_%", ["front.png", "side.png"])
    upload("SKU_%", ["back.png"])
    upload("SKU_X", ["other.png"])

    items = client.get("/api/asset-groups", params={"number": " SKU_% "}).json()["items"]
    assert len(items) == 1
    assert [image["filename"] for image in items[0]["images"]] == ["front.png", "side.png", "back.png"]
    assert all(client.get(image["url"]).status_code == 200 for image in items[0]["images"])
    for number in ("SKU_", "sku_%", " ", "missing"):
        assert client.get("/api/asset-groups", params={"number": number}).json()["items"] == []
    assert len(client.get("/api/asset-groups", params={"search": "SKU_"}).json()["items"]) >= 2
