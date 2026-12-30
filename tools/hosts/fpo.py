"""fpo.xxx — KVS sister tube of porntrex: performer search, same card markup."""
import util
from hosts import kvs

SITE = "https://www.fpo.xxx"
HOST = "fpo"
MAX_PAGES = 2


def search(name, variants=()):
    slug = util.slugify(name)
    items = kvs.crawl(f"{SITE}/search/{slug}/", SITE, max_pages=MAX_PAGES)
    if not items:
        items = kvs.crawl(f"{SITE}/search/{slug}/thirty-all-min/", SITE, max_pages=MAX_PAGES)
    for item in items:
        item["host"] = HOST
        item["kind"] = "mp4"
        item["by_model"] = False
    return items
