using BaonWise.Data;
using BaonWise.Data.Entities;
using BaonWise.Models.ViewModels;
using Microsoft.EntityFrameworkCore;

namespace BaonWise.Services;

/// <summary>
/// Real finance service: reads and saves data in SQL Server using EF Core.
/// It returns the SAME view models the old MockFinanceService returned,
/// so the Razor views and baonwise.js do not need any changes.
///
/// Note: there is no login yet (Identity is Phase 2), so for now the app
/// always uses the first student in the database.
/// </summary>
public class FinanceService : IFinanceService
{
    private readonly BaonWiseDbContext _db;

    public FinanceService(BaonWiseDbContext db)
    {
        _db = db;
    }

    // ------------------------------------------------------------------
    // 1. All transactions (newest first)
    // ------------------------------------------------------------------
    public IReadOnlyList<TransactionItemViewModel> GetAllTransactions()
    {
        var student = GetCurrentStudent();

        return _db.Transactions
            .AsNoTracking()                                   // read-only query = a bit faster
            .Include(t => t.Category)                         // also load the category (name + icon)
            .Where(t => t.StudentId == student.Id)
            .OrderByDescending(t => t.Date)
            .ThenByDescending(t => t.Id)
            .AsEnumerable()
            .Select(ToViewModel)
            .ToList();
    }

    // ------------------------------------------------------------------
    // 2. Save a new transaction (called by the Add Transaction form)
    // ------------------------------------------------------------------
    public TransactionItemViewModel AddTransaction(AddTransactionInputModel input)
    {
        var student = GetCurrentStudent();

        var type = input.Type.Equals("income", StringComparison.OrdinalIgnoreCase)
            ? TransactionType.Income
            : TransactionType.Expense;

        // Find the category by the name the form sent. If it does not exist, use a default one.
        var categoryName = input.Category.Trim();
        var category = _db.Categories.FirstOrDefault(c => c.Name == categoryName)
                       ?? _db.Categories.First(c => c.Name == (type == TransactionType.Income ? "Gift & Bonus" : "Other"));

        var transaction = new Transaction
        {
            StudentId = student.Id,
            CategoryId = category.Id,
            Description = input.Description.Trim(),
            Amount = input.Amount,
            Date = input.Date.Date,                           // keep the date only
            Type = type,
            Notes = string.IsNullOrWhiteSpace(input.Notes) ? null : input.Notes.Trim()
        };

        _db.Transactions.Add(transaction);
        _db.SaveChanges();                                    // <- this runs the INSERT in SQL Server

        transaction.Category = category;                      // so ToViewModel can read the name/icon
        return ToViewModel(transaction);
    }

    // ------------------------------------------------------------------
    // 3. Dashboard numbers
    // ------------------------------------------------------------------
    public DashboardViewModel GetDashboardViewModel()
    {
        var student = GetCurrentStudent();

        var today = DateTime.Today;
        var monthStart = new DateTime(today.Year, today.Month, 1);
        // The week starts on Monday.
        var weekStart = today.AddDays(-((int)today.DayOfWeek == 0 ? 6 : (int)today.DayOfWeek - 1));
        var daysLeftInWeek = Math.Max(1, 7 - (int)(today - weekStart).TotalDays);

        // Settings saved in the database (0 if the student has none yet).
        var weeklyAllowance = _db.WeeklyAllowances
            .Where(w => w.StudentId == student.Id)
            .OrderByDescending(w => w.Id)
            .Select(w => w.Amount)
            .FirstOrDefault();

        var monthlyBudgetLimit = _db.Budgets
            .Where(b => b.StudentId == student.Id)
            .OrderByDescending(b => b.Id)
            .Select(b => b.MonthlyLimit)
            .FirstOrDefault();

        // Load the last 5 months of transactions ONCE, then do the math in C#.
        // (Simple to read; fine for a student-sized amount of data.)
        var historyStart = monthStart.AddMonths(-4);
        var allTx = _db.Transactions
            .AsNoTracking()
            .Include(t => t.Category)
            .Where(t => t.StudentId == student.Id && t.Date >= historyStart)
            .OrderByDescending(t => t.Date)
            .ThenByDescending(t => t.Id)
            .ToList();

        // ---- This month ----
        var monthTx = allTx.Where(t => t.Date >= monthStart).ToList();
        var monthlyIncome = monthTx.Where(t => t.Type == TransactionType.Income).Sum(t => t.Amount);
        var monthlyExpenses = monthTx.Where(t => t.Type == TransactionType.Expense).Sum(t => t.Amount);
        var monthlyIncomeCount = monthTx.Count(t => t.Type == TransactionType.Income);
        var monthlyExpenseCount = monthTx.Count(t => t.Type == TransactionType.Expense);

        // ---- This week and today ----
        var weeklyExpenses = allTx
            .Where(t => t.Type == TransactionType.Expense && t.Date >= weekStart)
            .Sum(t => t.Amount);

        var spentToday = allTx
            .Where(t => t.Type == TransactionType.Expense && t.Date.Date == today)
            .Sum(t => t.Amount);

        // ---- Spending guidance card ----
        var weeklyRemaining = weeklyAllowance - weeklyExpenses;
        var safeDailyLimit = Math.Max(0m, Math.Round(weeklyRemaining / daysLeftInWeek, 2));

        var onPace = spentToday <= safeDailyLimit;
        var guidanceStatus = onPace ? "On Pace" : "Watch Spend";
        var guidanceHeadline = onPace
            ? $"You can safely spend {safeDailyLimit:N2} today"
            : "Slow down today's discretionary spend";
        var guidanceTip = onPace
            ? $"You've spent ₱{spentToday:N0} today out of your ₱{safeDailyLimit:N0} daily safe allowance. Packing snacks tomorrow keeps your weekend buffer intact."
            : $"Today's spend (₱{spentToday:N0}) exceeded your ₱{safeDailyLimit:N0} daily safe target. Stick to essentials for the next {daysLeftInWeek} day(s).";

        // ---- Monthly budget card ----
        var budgetPercent = monthlyBudgetLimit > 0 ? (int)Math.Round((monthlyExpenses / monthlyBudgetLimit) * 100m) : 0;
        var budgetTone = budgetPercent >= 100 ? "danger" : (budgetPercent >= 80 ? "warning" : "success");
        var budgetStatus = budgetPercent >= 100 ? "Over Budget" : (budgetPercent >= 80 ? "Approaching Limit" : "On Track");

        // ---- Expense breakdown (donut chart): this month's expenses grouped by category ----
        var expenseTotal = Math.Max(1m, monthlyExpenses);
        var palette = new[] { "#456882", "#604536", "#9BB4C8", "#B68D6A", "#3A7D6B", "#C57B57" };
        var breakdown = monthTx
            .Where(t => t.Type == TransactionType.Expense)
            .GroupBy(t => t.Category.Name)
            .Select(g => new { Category = g.Key, Amount = g.Sum(x => x.Amount) })
            .OrderByDescending(x => x.Amount)
            .Select((x, idx) => new CategoryExpenseSlice
            {
                Category = x.Category,
                Amount = x.Amount,
                Percentage = (int)Math.Round((x.Amount / expenseTotal) * 100m),
                ColorHex = palette[idx % palette.Length]
            })
            .ToList();

        // ---- Income vs Expenses bar chart: the last 4 months + this month ----
        var cashFlowSeries = new List<MonthlyCashFlowPoint>();
        for (var monthsAgo = 4; monthsAgo >= 0; monthsAgo--)
        {
            var start = monthStart.AddMonths(-monthsAgo);
            var end = start.AddMonths(1);
            var inThatMonth = allTx.Where(t => t.Date >= start && t.Date < end).ToList();

            cashFlowSeries.Add(new MonthlyCashFlowPoint
            {
                MonthLabel = start.ToString("MMM"),
                Income = inThatMonth.Where(t => t.Type == TransactionType.Income).Sum(t => t.Amount),
                Expenses = inThatMonth.Where(t => t.Type == TransactionType.Expense).Sum(t => t.Amount)
            });
        }

        // ---- Daily spending line chart: the last 7 days ----
        var trajectory = Enumerable.Range(0, 7)
            .Select(offset =>
            {
                var day = today.AddDays(-6 + offset);
                return new DailySpendingPoint
                {
                    DayLabel = day.ToString("MMM dd"),
                    Amount = allTx.Where(t => t.Type == TransactionType.Expense && t.Date.Date == day).Sum(t => t.Amount)
                };
            })
            .ToList();

        // ---- Put everything into the view model the page expects ----
        return new DashboardViewModel
        {
            Student = ToStudentViewModel(student),
            Currency = new CurrencySettingsViewModel { Code = "PHP", Symbol = "₱" },
            WeeklyAllowance = weeklyAllowance,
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
                LimitAmount = monthlyBudgetLimit,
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
            RecentTransactions = allTx.Take(5).Select(ToViewModel).ToList(),
            NewTransaction = new AddTransactionInputModel { Date = today }
        };
    }

    // ------------------------------------------------------------------
    // 4. Pages that are still "previews" (Weekly Budget, Settings, Login, ...)
    // ------------------------------------------------------------------
    public ModulePreviewViewModel GetModulePreview(string moduleName)
    {
        var dashboard = GetDashboardViewModel();

        var (title, subtitle, note) = moduleName switch
        {
            "WeeklyBudget" => ("Weekly Budget", "Plan your weekly baon split across school days and essentials.", "Phase 2 module preview — interactive weekly envelope controls coming next."),
            "Transactions" => ("Transactions", "Complete student ledger with search, category filters, and editing.", "Showing your saved transactions from the SQL Server database."),
            "BudgetsGoals" => ("Budgets & Goals", "Set category spending limits and student savings milestones.", "Phase 2 module preview — category cap management ready for backend binding."),
            "Analytics" => ("Analytics", "Deep-dive spending trends, 50/30/20 ratios, and habit insights.", "Phase 2 module preview — extended student financial habit reports."),
            "Settings" => ("Settings", "Manage student profile, default currency, and alert thresholds.", "Phase 2 module preview — preference & alert settings."),
            "Login" => ("Log In", "Sign in to sync your BaonWise allowance and budget history.", "Phase 2 authentication preview — ASP.NET Core Identity ready."),
            "Register" => ("Create Account", "Set up your student BaonWise profile and weekly baon goal.", "Phase 2 registration preview — ASP.NET Core Identity ready."),
            _ => ("BaonWise", "Spend wisely. Make every peso count.", string.Empty)
        };

        return new ModulePreviewViewModel
        {
            Student = dashboard.Student,
            PageTitle = title,
            BreadcrumbLabel = title,
            Subtitle = subtitle,
            PhaseNote = note,
            Transactions = GetAllTransactions().ToList(),
            WeeklyAllowance = dashboard.WeeklyAllowance,
            WeeklyRemaining = dashboard.WeeklyRemainingBalance,
            MonthlyBudgetLimit = dashboard.MonthlyBudgetLimit.LimitAmount,
            MonthlyExpenses = dashboard.MonthlyExpenses
        };
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    /// <summary>
    /// Until Identity (login) is added, the app uses the first student in the table.
    /// </summary>
    private Student GetCurrentStudent()
    {
        var student = _db.Students.AsNoTracking().OrderBy(s => s.Id).FirstOrDefault();
        if (student == null)
        {
            throw new InvalidOperationException(
                "No student found in the database. Did you run 'dotnet ef database update'?");
        }
        return student;
    }

    /// <summary>Turns a Student row into the small profile object the layout/greeting uses.</summary>
    private static StudentProfileViewModel ToStudentViewModel(Student s)
    {
        var parts = s.FullName.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var firstName = parts.Length > 0 ? parts[0] : s.FullName;

        var suffix = s.YearLevel switch
        {
            1 => "1st",
            2 => "2nd",
            3 => "3rd",
            _ => $"{s.YearLevel}th"
        };

        return new StudentProfileViewModel
        {
            FullName = s.FullName,
            FirstName = firstName,
            Email = s.Email,
            ProgramAndYear = $"{s.Program} • {suffix} Year",
            AvatarInitials = firstName.Length > 0 ? firstName[..1].ToUpper() : "?"
        };
    }

    /// <summary>Turns a Transaction row (with its Category loaded) into what the UI/JSON expects.</summary>
    private static TransactionItemViewModel ToViewModel(Transaction t) => new()
    {
        Id = $"tx-{t.Id}",
        Description = t.Description,
        Category = t.Category.Name,
        CategoryIcon = t.Category.Icon,
        Date = t.Date,
        Type = t.Type == TransactionType.Income ? "income" : "expense",   // the UI uses lowercase text
        Amount = t.Amount,
        Notes = t.Notes
    };
}
