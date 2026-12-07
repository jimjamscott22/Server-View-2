from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.main import mount_dashboard


def make_app() -> FastAPI:
    app = FastAPI()

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


def write_build(dist: Path) -> None:
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>Server-View</title>")
    (dist / "assets" / "app.js").write_text("console.log('hi');")


def test_serves_built_dashboard_at_root(tmp_path: Path) -> None:
    write_build(tmp_path)
    app = make_app()

    assert mount_dashboard(app, tmp_path) is True
    client = TestClient(app)

    index = client.get("/")
    assert index.status_code == 200
    assert "Server-View" in index.text
    assert client.get("/assets/app.js").status_code == 200


def test_api_routes_take_precedence_over_dashboard(tmp_path: Path) -> None:
    write_build(tmp_path)
    app = make_app()
    mount_dashboard(app, tmp_path)

    response = TestClient(app).get("/api/health")

    assert response.json() == {"status": "ok"}


def test_skips_mount_without_a_build(tmp_path: Path) -> None:
    app = make_app()

    assert mount_dashboard(app, tmp_path) is False
    assert TestClient(app).get("/").status_code == 404
