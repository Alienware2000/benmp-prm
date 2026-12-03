import { describe, expect, it } from "vitest";
import {
  isCashCurrency,
  parseCashAmount,
  parseGiverNames,
  summariseCashGiving,
  toUsdCents,
  type CashGivingEntry,
} from "./cash-giving";

describe("parseCashAmount", () => {
  it("reads a positive amount with up to two decimals as × 100", () => {
    expect(parseCashAmount("1,250.50")).toEqual({ ok: true, minor: 125050 });
    expect(parseCashAmount("300")).toEqual({ ok: true, minor: 30000 });
  });
  it("refuses blank, zero, negative and malformed amounts", () => {
    for (const raw of ["", "0", "-5", "12.345", "abc"]) expect(parseCashAmount(raw).ok).toBe(false);
  });
});

describe("parseGiverNames", () => {
  it("takes one name per line, dropping blanks and tidying spaces", () => {
    expect(parseGiverNames("Ama  Mensah\n\n  Kwame Boateng \r\nAma Mensah")).toEqual({
      ok: true,
      names: ["Ama Mensah", "Kwame Boateng", "Ama Mensah"],
    });
  });
  it("needs at least one name", () => {
    expect(parseGiverNames(" \n ").ok).toBe(false);
  });
});

describe("currencies and conversion", () => {
  it("knows the listed currencies only", () => {
    expect(isCashCurrency("GHS")).toBe(true);
    expect(isCashCurrency("XYZ")).toBe(false);
  });
  it("converts at units per US dollar", () => {
    // GHS 1,188.09 at 11.880874 per dollar is about $100.
    expect(toUsdCents(118809, 11.880874)).toBe(10000);
  });
});

describe("summariseCashGiving", () => {
  const entry = (over: Partial<CashGivingEntry>): CashGivingEntry => ({
    regionCode: "UDGH",
    regionName: "UD Ghana",
    hubLabel: "Hub 1 - Accra",
    churchName: "Grace",
    currency: "GHS",
    amountMinor: 10000,
    usdCents: 1000,
    names: ["A"],
    ...over,
  });

  it("adds several submissions for the same church together", () => {
    const s = summariseCashGiving([entry({}), entry({ amountMinor: 5000, usdCents: 500, names: ["B", "C"] })]);
    expect(s.churches).toHaveLength(1);
    expect(s.churches[0]).toMatchObject({ submissions: 2, amounts: { GHS: 15000 }, usdCents: 1500 });
    expect(s.churches[0].names).toEqual(["A", "B", "C"]);
    expect(s).toMatchObject({ usdCents: 1500, names: 3, usdPending: 0 });
  });

  it("keeps a submission without a rate out of the dollars and flags it", () => {
    const s = summariseCashGiving([entry({}), entry({ churchName: "Hope", usdCents: null })]);
    expect(s.usdCents).toBe(1000);
    expect(s.usdPending).toBe(1);
    expect(s.churches.find((c) => c.churchName === "Hope")?.usdPending).toBe(true);
  });

  it("totals by quadrant, largest first", () => {
    const s = summariseCashGiving([
      entry({}),
      entry({ regionCode: "UJ", regionName: "UJ", churchName: "X", usdCents: 5000 }),
    ]);
    expect(s.byRegion.map((r) => r.regionCode)).toEqual(["UJ", "UDGH"]);
  });
});
