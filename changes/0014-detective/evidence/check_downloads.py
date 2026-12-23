"""Checks the browser's downloads against the answers make_folder.py wrote, with Python's own csv and zip readers.
Usage: python -I check_downloads.py <out>"""
import csv, hashlib, io, json, os, sys, zipfile

out = sys.argv[1]
t = json.load(open(os.path.join(out, "truth.json")))
bad = 0


def check(what, ok, detail=""):
    global bad
    bad += not ok
    print(("ok    " if ok else "FAIL  ") + what + (f"  {detail}" if detail else ""))


rows = lambda raw: list(csv.reader(io.StringIO(raw.decode("utf-8"), newline="")))
z = zipfile.ZipFile(os.path.join(out, "downloads", "detective.zip"))
check("zip is sound", z.testzip() is None, ", ".join(z.namelist()))

got = rows(z.read("cleaned/customers list.csv"))
want = [["Customer ID", "Full name", "Email", "City", "Customer since"]] + [[c["id"], c["name"], c["email"], c["city"], c["since"]] for c in t["customers"]]
check("customers cleaned: all 60 rows and 300 cells as they should be", got == want, "" if got == want else str([(a, b) for a, b in zip(got, want) if a != b][:3]))

got = rows(z.read("cleaned/orders 2025.xlsx-Orders.csv") if "cleaned/orders 2025.xlsx-Orders.csv" in z.namelist() else z.read("cleaned/orders 2025-Orders.csv"))
want = [["Order no", "Customer ID", "Order date", "Status", "Total"]] + [[str(o["no"]), o["customer"], o["date"], o["status"], o["total"]] for o in t["orders"]]
check("orders cleaned: 180 rows, text amounts now numbers, one spelling of each status", got == want, "" if got == want else str([(a, b) for a, b in zip(got, want) if a != b][:3]))

got = rows(z.read("cleaned/payments.csv"))
want = [[str(p["payment_id"]), str(p["order_no"]), p["paid_on"], p["method"], p["amount"]] for p in t["payments"]]
check("payments: 120 rows unchanged from the JSON", got[0] == ["payment_id", "order_no", "paid_on", "method", "amount"] and [r[:4] + [float(r[4])] for r in got[1:]] == want)

joined = rows(z.read("joined.csv"))
head, body = joined[0], [dict(zip(joined[0], r)) for r in joined[1:]]
by_id = {c["id"]: c for c in t["customers"]}
right = all(r["Full name"] == by_id.get(r["Customer ID"], {}).get("name", "") and r["Email"] == by_id.get(r["Customer ID"], {}).get("email", "") for r in body)
check("joined: one row per order, with the right customer on each", [r["Order no"] for r in body] == [str(o["no"]) for o in t["orders"]] and right, f"{len(body)} rows, columns {head}")
paid = {str(p["order_no"]): p for p in t["payments"]}
check("joined: each payment is on its own order, and orders without one are empty", all((r["payment_id"], r["paid_on"], r["method"]) == ((str(paid[r["Order no"]]["payment_id"]), paid[r["Order no"]]["paid_on"], paid[r["Order no"]]["method"]) if r["Order no"] in paid else ("", "", "")) for r in body))
check("joined: sum of amounts not inflated by the join", abs(sum(float(r["amount"] or 0) for r in body) - sum(p["amount"] for p in t["payments"])) < 0.005)

got = rows(z.read("cleaned/products.csv"))
check("products.parquet: 30 rows", len(got) == 31 and got[0] == ["sku", "product_name", "price"] and got[1][:2] == ["SKU10000", "Lamp model 0"])
got = rows(z.read("cleaned/stock.csv"))
check("stock.parquet: its own 15 rows, not the other file's", len(got) == 16 and got[0] == ["sku", "counted_on", "shelf", "in_stock"] and got[15] == ["SKU10196", "2025-05-31", "Row 2", "42"], str(got[-1]))

report = z.read("detective-report.html").decode()
for text in ["customers list.csv", "Customer list – head office", "Accepted", "Rejected", "broken.xlsx", "Not answered"]:
    check(f"report mentions “{text}”", text in report)
check("report has no scripts or outside links", "<script" not in report and "http" not in report)

folder = os.path.join(out, "June handover")
same = all(hashlib.sha256(open(os.path.join(folder, p), "rb").read()).hexdigest() == h and os.stat(os.path.join(folder, p)).st_mtime_ns == m for p, (h, m) in t["hashes"].items())
now = sum(len(n) for _, _, n in os.walk(folder))
check("originals: every file has the same bytes and modified time, and none was added", same and now == len(t["hashes"]), f"{now} files")
print("FAILED" if bad else "ALL CHECKS PASS", bad)
sys.exit(1 if bad else 0)
