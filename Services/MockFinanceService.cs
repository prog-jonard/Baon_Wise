using BaonWise.Models.ViewModels;

namespace BaonWise.Services;

/// <summary>
/// Realistic student Philippine Peso mock data service for BaonWise Phase 1.
/// </summary>
public class MockFinanceService : IMockFinanceService
{
    private readonly List<TransactionItemViewModel> _transactions;
    private readonly StudentProfileViewModel _student;
    private readonly decimal _weeklyAllowance = 2500m;
    private readonly decimal _monthlyBudgetLimit = 10000m;

    public MockFinanceService()
    {
        _student = new StudentProfileViewModel
        {
            FullName = "J",
            FirstName = "J",
            Email = "jamila@student.edu.ph",
            ProgramAndYear = "BS Computer Science • 2nd Year",
            AvatarInitials = "J"
        };

        var today = DateTime.Today;
        _transactions = new List<TransactionItemViewModel>
        {
            new() { Id = "tx-101", Description = "Lunch & Bottled Water", Category = "Food & Baon", CategoryIcon = "utensils", Date = today, Type = "expense", Amount = 115m, Notes = "Campus meal" },
            new() { Id = "tx-102", Description = "Jeepney & LRT Commute Pass", Category = "Transportation", CategoryIcon = "bus", Date = today, Type = "expense", Amount = 78m, Notes = "Roundtrip campus commute" },
            new() { Id = "tx-103", Description = "Weekly Allowance Transfer", Category = "Allowance", CategoryIcon = "wallet", Date = today.AddDays(-1), Type = "income", Amount = 2500m, Notes = "Parents weekly baon" },
            new() { Id = "tx-104", Description = "Thesis Printing & Binding", Category = "School Supplies", CategoryIcon = "book-open", Date = today.AddDays(-2), Type = "expense", Amount = 240m, Notes = "Chapter 1-3 draft" },
            new() { Id = "tx-105", Description = "Iced Matcha Study Session", Category = "Snacks & Coffee", CategoryIcon = "coffee", Date = today.AddDays(-3), Type = "expense", Amount = 145m, Notes = "Group review" },
            new() { Id = "tx-106", Description = "Mobile Data Load Promo", Category = "Utilities & Load", CategoryIcon = "smartphone", Date = today.AddDays(-5), Type = "expense", Amount = 299m, Notes = "Monthly student plan" },
            new() { Id = "tx-107", Description = "Peer Math Tutoring Stipend", Category = "Side Hustle", CategoryIcon = "laptop", Date = today.AddDays(-6), Type = "income", Amount = 1500m, Notes = "2-hour review session" },
            new() { Id = "tx-108", Description = "Dormitory Monthly Share", Category = "Housing & Dorm", CategoryIcon = "home", Date = today.AddDays(-8), Type = "expense", Amount = 3500m, Notes = "Shared dorm rent" },
            new() { Id = "tx-109", Description = "Monthly Allowance Deposit", Category = "Allowance", CategoryIcon = "wallet", Date = today.AddDays(-12), Type = "income", Amount = 7500m, Notes = "Main monthly baon" },
            new() { Id = "tx-110", Description = "Weekly Grocery & Pantry Stock", Category = "Food & Baon", CategoryIcon = "shopping-bag", Date = today.AddDays(-10), Type = "expense", Amount = 980m, Notes = "Breakfast & snacks" },
            new() { Id = "tx-111", Description = "Campus Org Shirt & Dues", Category = "Personal & Org", CategoryIcon = "shirt", Date = today.AddDays(-14), Type = "expense", Amount = 450m, Notes = "IT Society fee" }
        };
    }

    public IReadOnlyList<TransactionItemViewModel> GetAllTransactions()
        => _transactions.OrderByDescending(t => t.Date).ToList();

    public TransactionItemViewModel AddMockTransaction(AddTransactionInputModel input)
    {
        var icon = input.Category switch
        {
            "Food & Baon" => "utensils",
            "Transportation" => "bus",
            "School Supplies" => "book-open",
            "Snacks & Coffee" => "coffee",
            "Utilities & Load" => "smartphone",
            "Housing & Dorm" => "home",
            "Allowance" => "wallet",
            "Side Hustle" => "laptop",
            _ => "receipt"
        };

        var created = new TransactionItemViewModel
        {
            Id = $"tx-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}",
            Description = input.Description.Trim(),
            Category = input.Category,
            CategoryIcon = icon,
            Date = input.Date,
            Type = input.Type,
            Amount = input.Amount,
            Notes = input.Notes?.Trim()
        };

        _transactions.Insert(0, created);
        return created;
    }

    public DashboardViewModel GetDashboardViewModel()
    {
        var today = DateTime.Today;
        var monthStart = new DateTime(today.Year, today.Month, 1);
        var weekStart = today.AddDays(-((int)today.DayOfWeek == 0 ? 6 : (int)today.DayOfWeek - 1));
        var daysLeftInWeek = Math.Max(1, 7 - (int)(today - weekStart).TotalDays);

        var monthlyTxs = _transactions.Where(t => t.Date >= monthStart || t.Date >= today.AddDays(-25)).ToList();
        var monthlyIncome = monthlyTxs.Where(t => t.Type == "income").Sum(t => t.Amount);
        var monthlyExpenses = monthlyTxs.Where(t => t.Type == "expense").Sum(t => t.Amount);
        var monthlyIncomeCount = monthlyTxs.Count(t => t.Type == "income");
        var monthlyExpenseCount = monthlyTxs.Count(t => t.Type == "expense");

        var weeklyExpenses = _transactions
            .Where(t => t.Type == "expense" && t.Date >= weekStart)
            .Sum(t => t.Amount);

        var spentToday = _transactions
            .Where(t => t.Type == "expense" && t.Date.Date == today)
            .Sum(t => t.Amount);

        var weeklyRemaining = _weeklyAllowance - weeklyExpenses;
        var safeDailyLimit = Math.Max(0m, Math.Round(weeklyRemaining / daysLeftInWeek, 2));

        var guidanceStatus = spentToday <= safeDailyLimit ? "On Pace" : "Watch Spend";
        var guidanceHeadline = spentToday <= safeDailyLimit
            ? $"You can safely spend {safeDailyLimit:N2} today"
            : "Slow down today's discretionary spend";
        var guidanceTip = spentToday <= safeDailyLimit
            ? $"You've spent ₱{spentToday:N0} today out of your ₱{safeDailyLimit:N0} daily safe allowance. Packing snacks tomorrow keeps your weekend buffer intact."
            : $"Today's spend (₱{spentToday:N0}) exceeded your ₱{safeDailyLimit:N0} daily safe target. Stick to essentials for the next {daysLeftInWeek} day(s).";

        var budgetPercent = _monthlyBudgetLimit > 0 ? (int)Math.Round((monthlyExpenses / _monthlyBudgetLimit) * 100m) : 0;
        var budgetTone = budgetPercent >= 100 ? "danger" : (budgetPercent >= 80 ? "warning" : "success");
        var budgetStatus = budgetPercent >= 100 ? "Over Budget" : (budgetPercent >= 80 ? "Approaching Limit" : "On Track");

        // Breakdown by category
        var expenseTotal = Math.Max(1m, monthlyExpenses);
        var palette = new[] { "#456882", "#604536", "#9BB4C8", "#B68D6A", "#3A7D6B", "#C57B57" };
        var breakdown = monthlyTxs
            .Where(t => t.Type == "expense")
            .GroupBy(t => t.Category)
            .Select((g, idx) =>
            {
                var sum = g.Sum(x => x.Amount);
                return new CategoryExpenseSlice
                {
                    Category = g.Key,
                    Amount = sum,
                    Percentage = (int)Math.Round((sum / expenseTotal) * 100m),
                    ColorHex = palette[idx % palette.Length]
                };
            })
            .OrderByDescending(x => x.Amount)
            .ToList();

        // Monthly Income vs Expenses series (last 5 months + current month)
        var cashFlowSeries = new List<MonthlyCashFlowPoint>
        {
            new() { MonthLabel = today.AddMonths(-4).ToString("MMM"), Income = 9200m, Expenses = 6850m },
            new() { MonthLabel = today.AddMonths(-3).ToString("MMM"), Income = 10400m, Expenses = 7400m },
            new() { MonthLabel = today.AddMonths(-2).ToString("MMM"), Income = 9800m, Expenses = 7120m },
            new() { MonthLabel = today.AddMonths(-1).ToString("MMM"), Income = 11000m, Expenses = 6900m },
            new() { MonthLabel = today.ToString("MMM"), Income = monthlyIncome, Expenses = monthlyExpenses }
        };

        // Daily Spending Trajectory (last 7 days)
        var trajectory = Enumerable.Range(0, 7)
            .Select(offset =>
            {
                var day = today.AddDays(-6 + offset);
                var daySum = _transactions
                    .Where(t => t.Type == "expense" && t.Date.Date == day)
                    .Sum(t => t.Amount);
                // Provide realistic baseline for days without explicit logs in mock view
                if (daySum == 0 && offset < 5)
                {
                    daySum = new[] { 185m, 260m, 140m, 310m, 165m }[offset];
                }
                return new DailySpendingPoint
                {
                    DayLabel = day.ToString("MMM dd"),
                    Amount = daySum
                };
            })
            .ToList();

        return new DashboardViewModel
        {
            Student = _student,
            Currency = new CurrencySettingsViewModel { Code = "PHP", Symbol = "₱" },
            WeeklyAllowance = _weeklyAllowance,
            WeeklySpent = weeklyExpenses,
            DaysLeftInWeek = daysLeftInWeek,
            MonthlyIncome = monthlyIncome,
            MonthlyExpenses = monthlyExpenses,
            MonthlyIncomeCount = monthlyIncomeCount,
            MonthlyExpenseCount = monthlyExpenseCount,
            SpendingGuidance = new SpendingGuidanceViewModel
            {
                SafeDailyLimit = safeDailyLimit,
                SpentToday = spentToday,
                StatusBadge = guidanceStatus,
                Headline = guidanceHeadline,
                TipMessage = guidanceTip
            },
            MonthlyBudgetLimit = new MonthlyBudgetLimitViewModel
            {
                LimitAmount = _monthlyBudgetLimit,
                SpentAmount = monthlyExpenses,
                StatusLabel = budgetStatus,
                StatusTone = budgetTone
            },
            CashFlowSeries = cashFlowSeries,
            ExpenseBreakdown = breakdown,
            NetCashFlow = new NetCashFlowSummaryViewModel
            {
                TotalInflow = monthlyIncome,
                TotalOutflow = monthlyExpenses,
                HealthLabel = monthlyIncome >= monthlyExpenses ? "Healthy Surplus" : "Monthly Deficit"
            },
            DailySpendingTrajectory = trajectory,
            RecentTransactions = _transactions.OrderByDescending(t => t.Date).Take(5).ToList(),
            NewTransaction = new AddTransactionInputModel { Date = today }
        };
    }

    public ModulePreviewViewModel GetModulePreview(string moduleName)
    {
        var dashboard = GetDashboardViewModel();
        var (title, subtitle, note) = moduleName switch
        {
            "WeeklyBudget" => ("Weekly Budget", "Plan your weekly baon split across school days and essentials.", "Phase 2 module preview — interactive weekly envelope controls coming next."),
            "Transactions" => ("Transactions", "Complete student ledger with search, category filters, and editing.", "Showing current mock ledger entries ready for EF Core persistence."),
            "BudgetsGoals" => ("Budgets & Goals", "Set category spending limits and student savings milestones.", "Phase 2 module preview — category cap management ready for backend binding."),
            "Analytics" => ("Analytics", "Deep-dive spending trends, 50/30/20 ratios, and habit insights.", "Phase 2 module preview — extended student financial habit reports."),
            "Settings" => ("Settings", "Manage student profile, default currency, and alert thresholds.", "Phase 2 module preview — preference & alert settings."),
            "Login" => ("Log In", "Sign in to sync your BaonWise allowance and budget history.", "Phase 2 authentication preview — ASP.NET Core Identity ready."),
            "Register" => ("Create Account", "Set up your student BaonWise profile and weekly baon goal.", "Phase 2 registration preview — ASP.NET Core Identity ready."),
            _ => ("BaonWise", "Spend wisely. Make every peso count.", string.Empty)
        };

        return new ModulePreviewViewModel
        {
            Student = _student,
            PageTitle = title,
            BreadcrumbLabel = title,
            Subtitle = subtitle,
            PhaseNote = note,
            Transactions = _transactions.OrderByDescending(t => t.Date).ToList(),
            WeeklyAllowance = dashboard.WeeklyAllowance,
            WeeklyRemaining = dashboard.WeeklyRemainingBalance,
            MonthlyBudgetLimit = dashboard.MonthlyBudgetLimit.LimitAmount,
            MonthlyExpenses = dashboard.MonthlyExpenses
        };
    }
}
