"""Exercise the deployed app with real HTTP requests and record observed results."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


BASE = "http://127.0.0.1:18080"


def request(path, form=None):
    data = urlencode(form).encode("ascii") if form is not None else None
    try:
        response = urlopen(Request(BASE + path, data=data), timeout=12)
    except HTTPError as exc:
        response = exc
    with response:
        return response.status, json.load(response)


def assert_status(path, expected, form=None):
    status, body = request(path, form)
    assert status == expected, (path, expected, status, body)
    return body


def snapshot():
    return assert_status("/api/state", 200)


def run():
    assert assert_status("/api/health", 200)["database"] == "openGauss"
    original = snapshot()
    assert len(original["copies"]) == 6 and len(original["readers"]) == 3
    assert any(copy["title"] == "数据库系统概念" for copy in original["copies"])
    print("PASS | OpenGauss connection, six copies, three readers, UTF-8 titles")

    copy_id = next(copy["id"] for copy in original["copies"] if copy["available"])
    reader_id = original["readers"][0]["id"]
    assert_status("/api/borrow", 400, {"copyId": "bad", "readerId": reader_id})
    assert_status("/api/borrow", 400, {"copyId": 99999, "readerId": reader_id})
    print("PASS | Invalid identifier and foreign-key input rejected (HTTP 400)")

    borrow = {"copyId": copy_id, "readerId": reader_id}
    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(lambda _: request("/api/borrow", borrow), range(2)))
    assert sorted(status for status, _ in outcomes) == [200, 409], outcomes
    active = snapshot()
    assert not next(copy for copy in active["copies"] if copy["id"] == copy_id)["available"]
    loans = [loan for loan in active["loans"] if loan["copyId"] == copy_id and loan["returnedAt"] is None]
    assert len(loans) == 1
    print(f"PASS | Concurrent borrow of copy {copy_id}: 200 + 409; one active loan")

    loan = {"loanId": loans[0]["id"]}
    assert_status("/api/return", 200, loan)
    assert_status("/api/return", 409, loan)
    returned = snapshot()
    assert next(copy for copy in returned["copies"] if copy["id"] == copy_id)["available"]
    assert next(row for row in returned["loans"] if row["id"] == loan["loanId"])["returnedAt"]
    print(f"PASS | Loan {loan['loanId']} returned; repeated return rejected; history retained")

    assert_status("/api/borrow", 200, borrow)
    second = next(row for row in snapshot()["loans"] if row["copyId"] == copy_id and row["returnedAt"] is None)
    assert second["id"] != loan["loanId"]
    assert_status("/api/return", 200, {"loanId": second["id"]})
    print("PASS | Returned copy can be borrowed again; two separate loans saved")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default=BASE)
    BASE = parser.parse_args().base_url.rstrip("/")
    run()
