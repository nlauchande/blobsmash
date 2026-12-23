"""Makes one messy folder for the browser check, and the answers the downloads are checked against.
Usage: python make_folder.py <out>   (needs openpyxl and pyarrow). Writes <out>/folder and <out>/truth.json."""
import csv, datetime as dt, hashlib, json, os, random, sys

import openpyxl, pyarrow as pa, pyarrow.parquet as pq

out = sys.argv[1]
folder = os.path.join(out, "June handover")
os.makedirs(os.path.join(folder, "old stuff", "deeper"), exist_ok=True)
r = random.Random(14)
FIRST = "Thandi Sipho Lerato Pieter Amina Carlos Grace Daniel Fatima Johan".split()
LAST = "Nkosi Dlamini Naidoo Botha Machava Smith Patel Moyo".split()
CITY = ["Cape Town", "Durban", "Maputo", "Pretoria"]

customers = []
for i in range(1, 61):
    customers.append(dict(id=f"C{i:04}", name=f"{r.choice(FIRST)} {r.choice(LAST)}", email=f"p{i}@example.com",
                          city=r.choice(CITY), since=(dt.date(2021, 1, 1) + dt.timedelta(days=r.randrange(1400))).isoformat()))

# customers.csv: report title, mixed dates (day first), stray spaces, N/A, spellings
with open(os.path.join(folder, "customers list.csv"), "w", newline="", encoding="cp1252") as f:
    f.write("Customer list – head office\nPrinted 1 June 2025\n\n")
    w = csv.writer(f)
    w.writerow(["Customer ID", "Full name", "Email", "City", "Customer since"])
    for i, c in enumerate(customers):
        y, m, d = c["since"].split("-")
        since = [c["since"], f"{d}/{m}/{y}", f"{int(d)} {dt.date.fromisoformat(c['since']):%b} {y}"][i % 3]
        city = [c["city"], c["city"].upper(), c["city"] + " "][0 if i % 5 else 1 + i // 5 % 2]
        if i % 12 == 0:
            c["email"] = ""
        w.writerow([c["id"], c["name"], c["email"] or "N/A", city, since])

# orders.xlsx: two sheets; amounts typed as text with R and decimal comma, true Excel dates
orders = []
wb = openpyxl.Workbook()
ws = wb.active
ws.title = "Orders"
ws.append(["Order no", "Customer ID", "Order date", "Status", "Total"])
for i in range(1, 181):
    cust = r.choice(customers)["id"] if r.random() > 0.05 else f"C9{i:03}"
    o = dict(no=i, customer=cust, date=(dt.date(2025, 1, 1) + dt.timedelta(days=r.randrange(150))).isoformat(),
             status=r.choice(["Shipped", "Shipped", "Pending", "Returned"]), total=f"{r.uniform(20, 4000):.2f}")
    orders.append(o)
    whole, cents = o["total"].split(".")
    ws.append([i, cust, dt.date.fromisoformat(o["date"]), o["status"].lower() if i % 9 == 0 else o["status"],
               f"R {int(whole):,}".replace(",", " ") + f",{cents}"])
s2 = wb.create_sheet("Returns")
s2.append(["Return ID", "Order no", "Reason"])
returns = []
for k, o in enumerate([o for o in orders if o["status"] == "Returned"], 1):
    returns.append(dict(id=k, no=o["no"], reason=r.choice(["Too small", "Broken", "Changed mind"])))
    s2.append([k, o["no"], returns[-1]["reason"]])
wb.save(os.path.join(folder, "orders 2025.xlsx"))

# payments.json: nested under "data"; payment ids 1..n tempt a join with order numbers
payments = [dict(payment_id=k, order_no=o["no"], paid_on=o["date"], method=r.choice(["Card", "EFT", "Cash"]), amount=float(o["total"]))
            for k, o in enumerate(r.sample(orders, 120), 1)]
json.dump({"exported": "2025-06-01", "data": payments}, open(os.path.join(folder, "payments.json"), "w"))

# products.parquet, in a folder in a folder
pq.write_table(pa.table({"sku": [f"SKU{10000 + k * 7}" for k in range(30)], "product_name": [f"Lamp model {k}" for k in range(30)],
                         "price": [round(r.uniform(5, 900), 2) for _ in range(30)]}), os.path.join(folder, "old stuff", "deeper", "products.parquet"))

# stock.parquet: a second Parquet file, read after products.parquet and damaged.parquet
pq.write_table(pa.table({"sku": [f"SKU{10000 + k * 7}" for k in range(0, 30, 2)], "counted_on": ["2025-05-31"] * 15, "shelf": [f"Row {k % 4}" for k in range(15)],
                         "in_stock": [k * 3 for k in range(15)]}), os.path.join(folder, "old stuff", "stock.parquet"))

# meetings.csv: dates nobody can place, because every day is 12 or less
with open(os.path.join(folder, "old stuff", "meetings.csv"), "w", encoding="utf-16") as f:
    f.write("meeting;held on;notes\n")
    for k in range(20):
        f.write(f"{k + 1};{'2025-02-%02d' % (k % 9 + 1) if k % 4 == 0 else '%02d/%02d/2025' % (k % 5 + 1, k % 6 + 6)};Talked about the move, all fine\n")

# Things that must not stop the rest
open(os.path.join(folder, "broken.xlsx"), "wb").write(b"PK\x03\x04 not really a workbook")
open(os.path.join(folder, "empty.csv"), "w").close()
open(os.path.join(folder, "damaged.parquet"), "wb").write(b"PAR1" + bytes(200))
open(os.path.join(folder, "bad.json"), "w").write('{"a": [1, 2')
open(os.path.join(folder, "contract.pdf"), "wb").write(b"%PDF-1.4\n%fake")
open(os.path.join(folder, "old stuff", "budget.xls"), "wb").write(b"\xd0\xcf\x11\xe0" + bytes(64))
open(os.path.join(folder, "readme.txt"), "w").write("Hello, here are the files you asked for\nThe orders are in the workbook\nRegards\n")
open(os.path.join(folder, ".DS_Store"), "wb").write(bytes(8))

hashes = {}
for base, _, names in os.walk(folder):
    for name in names:
        p = os.path.join(base, name)
        hashes[os.path.relpath(p, folder)] = [hashlib.sha256(open(p, "rb").read()).hexdigest(), os.stat(p).st_mtime_ns]
json.dump(dict(customers=customers, orders=orders, returns=returns, payments=payments, hashes=hashes), open(os.path.join(out, "truth.json"), "w"), indent=1)
print("made", len(hashes), "files in", folder)
