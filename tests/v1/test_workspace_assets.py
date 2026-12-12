"""The v1 asset mount negotiates compression independently of authenticated data."""

from tests.v1 import test_workspace

workspace = test_workspace.workspace


def test_public_asset_transfer_preserves_originals_and_excludes_private_data(workspace):
    client, _, _ = workspace
    gzip = {"Accept-Encoding": "gzip"}
    for asset in ("vendor/tabler-1.7.3/tabler.min.css", "v1.js", "v1.css"):
        path = "/static/" + asset
        raw = client.get(path, headers={"Accept-Encoding": "identity"})
        compressed = client.get(path, headers=gzip)
        assert compressed.status_code == raw.status_code == 200
        assert "content-encoding" not in raw.headers
        assert compressed.headers.get("content-encoding") == "gzip"
        assert "accept-encoding" in compressed.headers["vary"].lower()
        assert compressed.content == raw.content

        part = client.get(path, headers=gzip | {"Range": "bytes=0-2047"})
        assert part.status_code == 206
        assert part.content == raw.content[:2048]
        assert "content-encoding" not in part.headers

    response = client.get("/api/v1/workspace", headers=test_workspace.headers() | gzip)
    assert response.status_code == 200
    assert "content-encoding" not in response.headers
    assert client.get("/static/caseproof.svg").status_code == 200
