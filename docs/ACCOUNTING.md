# What the figures mean

Every total comes from `business_summary` in `src/modules/insights.ts`. The overview, the finance page and the copilot all read it, so
they can't disagree. Amounts are whole minor units (kobo, pesewas) and quantities whole thousandths. No floating-point arithmetic.

This is a clear record of trading, not statutory accounts. It leaves out depreciation, loan interest and tax on profit, which is why the
last line says "estimated".

## Profit

| Figure | How it is worked out |
|---|---|
| Gross sales | Quantity × price of every line on sales made in the period, paid or not |
| Discounts | Taken off those sales |
| Returns | Goods returned in the period, at what the customer paid for them after discount |
| **Net sales** | Gross sales − discounts − returns |
| Cost of goods sold | The cost saved on each sale line, less the cost of returned goods that went back on the shelf |
| **Gross profit** | Net sales − cost of goods sold |
| Operating expenses | Expenses dated in the period |
| Stock written off | Damaged or lost goods at cost, less any put back |
| **Estimated operating surplus** | Gross profit − expenses − stock written off |

- **Tax collected** is shown apart. It belongs to the tax office, so it is never sales or profit. No tax is assumed: the owner adds the
  taxes that apply, and a sale keeps the tax it was made with.
- **Count corrections** are shown apart and left out of the surplus, because a miscount is not a loss until someone says so. Goods that are
  damaged or stolen should be written off instead.

## Cost: weighted average, fixed at the sale

- Each product carries the average cost of one unit on the shelf. A delivery at a new price moves it: 9 bags at 80 plus 9 at 100 makes
  18 at 90. Selling never moves it.
- Each sale line saves the cost it had that day. Changing a product's cost later changes what the shelf is worth, not past profit.
- Returned goods that can be sold again come back at the cost they left with. Goods that can't stay a cost of the sale.
- Stock value is quantity × average cost. A product recorded below zero counts as nothing, and the next delivery sets its cost afresh.

## Cash

Cash counts money on the day it moves, whatever it was for.

- **In**: payments from customers. **Out**: expenses, payments to suppliers and refunds.
- A sale on credit is profit now and cash later.
- **Buying stock is not an expense.** It is cash out (or a debt to the supplier) and becomes a cost when the goods sell. Counting both would
  count it twice.
- **A transfer** between the business's own accounts is neither cash in nor cash out. It appears only in the balances of the two accounts.
- **An account's balance** is its opening balance + money in − money out ± transfers. TILLWISE does not read the bank, so a balance is only
  as good as what has been recorded.

## Who owes what

- A sale owes its total − goods returned − payments + refunds. A payment for one sale settles that sale. A payment towards a balance settles
  the oldest sales first, and anything left over waits as credit.
- A refund is only what was paid beyond what the sale is still worth, so returning unpaid goods lowers the debt instead of paying out cash.
- The totals for customers and suppliers add up debts only. One customer's credit never hides what another owes.

Buying has four separate records, and only two of them change a figure:

| Step | Stock | Owed to the supplier | Expense |
|---|---|---|---|
| Purchase order, drafted, approved or sent | no change | no change | none |
| Goods received | up by what was counted in | up by their value | none, the cost waits in stock until sold |
| Supplier's invoice | no change | no change, it is the paper for goods already owed | none |
| Payment to the supplier | no change | down | none, only cash moves |

- An invoice that asks for a different total is pointed out, not accepted. What is owed stays the value of the goods received.
- A delivery fee on an order is not stock and is not owed. It becomes an expense when it is recorded as one.
- A customer's sale is late once their payment terms have passed. A bill is late after its due date, or its delivery date when it has none.
  Days are counted in the business's own timezone.

## History brought in from a spreadsheet

Past sales and expenses describe a time before the business used TILLWISE.

- They count in sales, profit and expenses on their own dates, and an unpaid past sale adds to what the customer owes.
- They move no stock, because the shelf was counted after them, and no account balance, because the opening balance already includes them. Their
  payments therefore belong to no account.
- The cost of a past sale is used when the sheet gives one. Without it the sale's cost is taken as the product's cost when it was imported.
- Voiding one takes it out of the totals and puts nothing back on the shelf.

## Mistakes

A posted record is never edited or deleted. Voiding it takes it out of every total, on the date it was first recorded, and keeps the record with
who voided it, when and why. So a past period can change when an entry in it is voided. Voiding a sale puts its goods back and reverses
its payments. Every change is in the audit trail, including each time an owner allowed a sale below zero stock.
