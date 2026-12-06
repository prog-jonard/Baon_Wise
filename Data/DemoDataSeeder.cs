using BaonWise.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace BaonWise.Data;

/// <summary>
/// Adds sample transactions the FIRST time the app runs (only when the Transactions table is empty).
///
/// Why not HasData? HasData needs fixed dates, and the dashboard looks at "this week" and
/// "this month". Sample data with fixed dates would look empty after a few days, so these
/// samples are dated relative to today instead.
///
/// You can delete this file (and the call in Program.cs) once you enter real data.
/// </summary>
public static class DemoDataSeeder
{
    public static void Seed(BaonWiseDbContext db)
    {
        if (db.Transactions.Any()) return;                          // already has data -> do nothing

        var student = db.Students.OrderBy(s => s.Id).FirstOrDefault();
        if (student == null) return;                                // seed student missing -> nothing to attach to

        // Look up category ids by name, e.g. cat["Allowance"]
        var cat = db.Categories.ToDictionary(c => c.Name, c => c);

        var today = DateTime.Today;

        // Helper: the date "n days ago", counted from today.
        // (Early in a month, some samples land in last month - that is normal.)
        DateTime DaysAgo(int n) => today.AddDays(-n);

        Transaction Make(string description, string category, int daysAgo, decimal amount, string notes) => new()
        {
            StudentId = student.Id,
            Description = description,
            CategoryId = cat[category].Id,
            Type = cat[category].Type,
            Date = DaysAgo(daysAgo),
            Amount = amount,
            Notes = notes
        };

        var samples = new List<Transaction>
        {
            Make("Lunch & Bottled Water",        "Food & Baon",      0,  115m,  "Campus meal"),
            Make("Jeepney & LRT Commute Pass",   "Transportation",   0,  78m,   "Roundtrip campus commute"),
            Make("Weekly Allowance Transfer",    "Allowance",        1,  2500m, "Parents weekly baon"),
            Make("Thesis Printing & Binding",    "School Supplies",  2,  240m,  "Chapter 1-3 draft"),
            Make("Iced Matcha Study Session",    "Snacks & Coffee",  3,  145m,  "Group review"),
            Make("Mobile Data Load Promo",       "Utilities & Load", 5,  299m,  "Monthly student plan"),
            Make("Peer Math Tutoring Stipend",   "Side Hustle",      6,  1500m, "2-hour review session"),
            Make("Dormitory Monthly Share",      "Housing & Dorm",   8,  3500m, "Shared dorm rent"),
            Make("Monthly Allowance Deposit",    "Allowance",        12, 7500m, "Main monthly baon"),
            Make("Weekly Grocery & Pantry Stock","Food & Baon",      10, 980m,  "Breakfast & snacks"),
            Make("Campus Org Shirt & Dues",      "Personal & Org",   14, 450m,  "IT Society fee")
        };

        // Older months (so the "Income vs Expenses" chart has something to show).
        // Same totals the mock data used: (income, expenses) for 4, 3, 2 and 1 months ago.
        var history = new[]
        {
            (monthsAgo: 4, income: 9200m,  expenses: 6850m),
            (monthsAgo: 3, income: 10400m, expenses: 7400m),
            (monthsAgo: 2, income: 9800m,  expenses: 7120m),
            (monthsAgo: 1, income: 11000m, expenses: 6900m)
        };
        foreach (var h in history)
        {
            var day = new DateTime(today.Year, today.Month, 15).AddMonths(-h.monthsAgo);
            samples.Add(new Transaction { StudentId = student.Id, Description = "Monthly Allowance Deposit", CategoryId = cat["Allowance"].Id,
                Type = TransactionType.Income, Date = day, Amount = h.income, Notes = "Sample history" });
            samples.Add(new Transaction { StudentId = student.Id, Description = "Dormitory Monthly Share", CategoryId = cat["Housing & Dorm"].Id,
                Type = TransactionType.Expense, Date = day, Amount = 3500m, Notes = "Sample history" });
            samples.Add(new Transaction { StudentId = student.Id, Description = "Food, Transport & Other", CategoryId = cat["Food & Baon"].Id,
                Type = TransactionType.Expense, Date = day, Amount = h.expenses - 3500m, Notes = "Sample history" });
        }

        db.Transactions.AddRange(samples);
        db.SaveChanges();
    }
}
