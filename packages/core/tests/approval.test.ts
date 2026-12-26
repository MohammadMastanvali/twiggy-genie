import { describe, expect, it } from "vitest";
import { addToCart, approveOrder, placeOrder, previewOrder } from "../src/index.js";
import { mkUser } from "../src/testing.js";

const strict = { requireAppApproval: true };

describe("app approval for MCP orders", () => {
  it("ignores caller booleans until the owner approves", async () => {
    const user = await mkUser({ defaultBudget: 100 });
    const other = await mkUser();
    await addToCart(user, { dishId: "d-paneer", quantity: 1, mode: "add" });
    const { confirmationId } = await previewOrder(user, {});
    const attempt = () => placeOrder(user, { confirmationId, approveOverBudget: true, approveHighValue: true }, strict);

    await expect(attempt()).rejects.toMatchObject({ code: "USER_APPROVAL_REQUIRED" });
    await expect(approveOrder(other, { confirmationId })).rejects.toMatchObject({ code: "CONFIRMATION_INVALID" });
    await approveOrder(user, { confirmationId }); // approved, but not the budget overrun
    await expect(attempt()).rejects.toMatchObject({ code: "BUDGET_APPROVAL_REQUIRED" });
    await approveOrder(user, { confirmationId, approveOverBudget: true });
    await expect(placeOrder(user, { confirmationId, approveOverBudget: false, approveHighValue: false }, strict)).resolves.toMatchObject({ status: "PLACED" });
  });
});

describe("budget boundary", () => {
  it("needs approval at ₹1 over the cap and not at the exact total", async () => {
    const user = await mkUser();
    await addToCart(user, { dishId: "d-paneer", quantity: 1, mode: "add" });
    const { summary } = await previewOrder(user, {});
    expect((await previewOrder(user, { budget: summary.total })).requiresBudgetApproval).toBe(false);
    expect((await previewOrder(user, { budget: summary.total - 1 })).requiresBudgetApproval).toBe(true);
  });
});
