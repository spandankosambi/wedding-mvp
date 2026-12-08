import { describe, it, expect } from "vitest";
import { fromPickedContact } from "@/lib/guests/contact-pick";

/* A contact tapped in the phone's contact list becomes a guest's name, number and email. */
describe("a contact from the phone", () => {
  it("takes the name, the mobile number and the email", () => {
    expect(fromPickedContact({ name: ["Ramesh Kaka"], tel: ["+91 98765 43210"], email: ["Ramesh@Example.com"] }))
      .toEqual({ name: "Ramesh Kaka", phone: "+91 98765 43210", email: "ramesh@example.com" });
  });
  it("prefers a mobile over a landline, whichever is listed first", () => {
    expect(fromPickedContact({ tel: ["022 2345 6789", "098765-43210"] }).phone).toBe("098765-43210");
    expect(fromPickedContact({ tel: ["+44 20 7946 0000"] }).phone).toBe("+44 20 7946 0000");
  });
  it("skips numbers too short to be real, and bad emails", () => {
    expect(fromPickedContact({ name: ["A"], tel: ["123", "1234"], email: ["not an email"] })).toEqual({ name: "A", phone: "", email: "" });
  });
  it("tidies spacing and keeps within the form's limits", () => {
    const g = fromPickedContact({ name: ["  Meena   Ben  "], tel: [" 98765  43210 "] });
    expect(g).toMatchObject({ name: "Meena Ben", phone: "98765 43210" });
    expect(fromPickedContact({ name: ["x".repeat(300)] }).name).toHaveLength(120);
  });
  it("nothing chosen, nothing filled", () => {
    expect(fromPickedContact(undefined)).toEqual({ name: "", phone: "", email: "" });
    expect(fromPickedContact({})).toEqual({ name: "", phone: "", email: "" });
  });
});
