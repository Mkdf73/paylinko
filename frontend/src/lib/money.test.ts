import { formatMoney, toMajorInput, toMinor } from "./money";

describe("money", () => {
  it("formate les devises sans décimales", () => {
    expect(formatMoney(5000, "XAF", 0)).toBe("5 000 XAF");
  });
  it("formate les devises à 2 décimales", () => {
    expect(formatMoney(15050, "KES", 2)).toBe("150,50 KES");
    expect(formatMoney(15000, "KES", 2)).toBe("150 KES");
  });
  it("convertit la saisie en unité mineure sans float", () => {
    expect(toMinor("5000", 0)).toBe(5000);
    expect(toMinor("150,5", 2)).toBe(15050);
    expect(toMinor("0.1", 2)).toBe(10);
    expect(toMinor("12.345", 2)).toBeNull();
    expect(toMinor("12.5", 0)).toBeNull();
    expect(toMinor("abc", 0)).toBeNull();
  });
  it("revient à la saisie", () => {
    expect(toMajorInput(15050, 2)).toBe("150.50");
    expect(toMajorInput(5000, 0)).toBe("5000");
  });
});
