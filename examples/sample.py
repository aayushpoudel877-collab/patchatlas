import requests
import ssl


def preview():
    return requests.get("https://example.invalid", verify=False, timeout=5)


def configured_context():
    return ssl.create_default_context()

