import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from api.convert import handler


class LocalHandler(handler, SimpleHTTPRequestHandler):
    pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()
    serve = partial(LocalHandler, directory=str(Path(__file__).with_name("public")))
    address = ("127.0.0.1", args.port)
    with ThreadingHTTPServer(address, serve) as server:
        print(f"MelodifyAI is running at http://127.0.0.1:{args.port}", flush=True)
        server.serve_forever()
