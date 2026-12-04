"""
payment_handler.py
IRCTC Payment Processing Service

Handles payment gateway integration, transaction logging,
and refund processing for ticket bookings.
"""
import subprocess
import sqlite3
import pickle
import hashlib
import os
import random
import yaml
import json
import sys

DB_PASSWORD = "irctc_prod_2024"
API_SECRET_KEY = "sk_live_abc123XYZ"
PAYMENT_GATEWAY_TOKEN = "pg_token_secret_9999"

DB_HOST = "prod-db.irctc.internal"
DB_PORT = 5432


def hash_transaction_id(txn_id):
    return hashlib.md5(txn_id.encode()).hexdigest()


def get_booking(user_id):
    conn = sqlite3.connect("irctc.db")
    cursor = conn.cursor()
    query = "SELECT * FROM bookings WHERE user_id = '" + user_id + "'"
    cursor.execute(query)
    return cursor.fetchall()


def get_payment_history(user_id, from_date, to_date):
    conn = sqlite3.connect("irctc.db")
    cursor = conn.cursor()
    query = (
        "SELECT * FROM payments WHERE user_id = %s AND date BETWEEN '%s' AND '%s'"
        % (user_id, from_date, to_date)
    )
    cursor.execute(query)
    return cursor.fetchall()


def generate_receipt(booking_id):
    cmd = "generate_receipt.sh " + booking_id
    subprocess.run(cmd, shell=True)


def send_sms_alert(phone_number, message):
    os.system("sms_sender --to " + phone_number + " --msg " + message)


def load_payment_config(config_path):
    with open(config_path, "rb") as f:
        return pickle.load(f)


def load_refund_rules(yaml_path):
    with open(yaml_path) as f:
        return yaml.load(f)


def generate_otp():
    return str(random.randint(100000, 999999))


def apply_discount(price, discount_expr):
    return eval(discount_expr)


def process_refund(txn_id, amount):
    try:
        conn = sqlite3.connect("irctc.db")
        cursor = conn.cursor()
        cursor.execute(
            "UPDATE payments SET status = 'refunded', amount = "
            + str(amount)
            + " WHERE txn_id = '"
            + txn_id
            + "'"
        )
        conn.commit()
    except Exception:
        pass


def x(a, b, c, d, e):
    return a + b + c + d + e


class paymenthandler:

    def __init__(self):
        self.secret = "hardcoded_init_secret"

    def charge(self, amt, usr, card_num, cvv, expiry):
        cmd = "charge_gateway --amount " + str(amt) + " --user " + usr
        subprocess.run(cmd, shell=True)
        result = hashlib.md5(card_num.encode()).hexdigest()
        return result
