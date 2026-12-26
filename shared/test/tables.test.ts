import { expect, it } from "vitest";
import { openDatabase } from "../src/db";

const insert = `INSERT INTO payments (id, chain_id, market, kind, round_id, commit_hash, seller, price, from_address,
	valid_after, valid_before, nonce, signature, state, created_at)
	VALUES (?, 84532, '0xa', ?, '1', '0x7', ?, '5', '0xb', 0, 1, ?, '0x', 'queued', 0)`;

it("stores one row for one signature", () => {
	const db = openDatabase();
	db.prepare(insert).run("first", "buy", "0xc", "0x1");
	expect(() => db.prepare(insert).run("second", "buy", "0xc", "0x1")).toThrow("UNIQUE");
	db.prepare(insert).run("third", "buy", "0xc", "0x2");
	db.close();
});

it("stores the same nonce again only after the payment has failed", () => {
	const db = openDatabase();
	db.prepare(insert).run("first", "commit", null, "0x1");
	expect(() => db.prepare(insert).run("second", "commit", null, "0x1")).toThrow("UNIQUE");
	db.exec("UPDATE payments SET state = 'failed'");
	db.prepare(insert).run("second", "commit", null, "0x1");
	expect(() => db.prepare(insert).run("third", "commit", null, "0x1")).toThrow("UNIQUE");
	db.close();
});

it("refuses an unknown kind of payment", () => {
	const db = openDatabase();
	expect(() => db.prepare(insert).run("first", "gift", null, "0x1")).toThrow("CHECK");
	db.close();
});

it("refuses a purchase that does not say whose forecast it is", () => {
	const db = openDatabase();
	expect(() => db.prepare(insert).run("first", "buy", null, "0x1")).toThrow("CHECK");
	db.prepare(insert).run("second", "commit", null, "0x2");
	db.close();
});
