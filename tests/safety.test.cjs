"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const {analyze} = require("../patchatlas/safety/checks.js");

test("plain conversation has no recognized warning signs", () => {
  assert.deepEqual(analyze("Can we meet near the library tomorrow?", "message"),
    {level:"none", flags:[], hosts:[]});
});

test("flags an urgent English OTP request and recognizes the actual shown host", () => {
  const result = analyze("Final warning: enter your OTP now at https://official.example@other.example/login.",
    "message");
  assert.equal(result.level, "stop");
  assert.deepEqual(result.hosts, ["other.example"]);
  for (const flag of ["secret","urgent","userinfo"]) assert.ok(result.flags.includes(flag));
});

test("detects Nepali requests and avoids common do-not-share advice", () => {
  assert.ok(analyze("खाता बन्द हुँदैछ। तुरुन्तै ओटीपी पठाउनुहोस्।", "message").flags.includes("secret"));
  assert.ok(!analyze("तपाईंको ओटीपी नदिनुहोस्।", "message").flags.includes("secret"));
  assert.ok(!analyze("Never share your OTP.", "message").flags.includes("secret"));
});

test("handles short links, literal IPs, and rejects non-web-address input", () => {
  assert.ok(analyze("https://bit.ly/example", "link").flags.includes("short"));
  assert.ok(analyze("http://192.0.2.12/", "link").flags.includes("ip"));
  assert.equal(analyze("this is not a link", "link").error, "badLink");
  assert.equal(analyze("example.org", "link").level, "verify");
});

test("mixed paragraph keeps explicit HTTP warning and ignores embedded newlines", () => {
  const result = analyze("See https://example.org and http://example.org.\nTake care.", "message");
  assert.ok(result.flags.includes("http"));
  assert.deepEqual(result.hosts, ["example.org"]);
});

test("reports suspicious address format without ever executing it", () => {
  assert.equal(analyze("ftp://example.org/file", "link").level, "stop");
  assert.equal(analyze("javascript:alert(1)", "link").error, "badLink");
});
