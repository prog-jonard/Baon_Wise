using System.ComponentModel.DataAnnotations;

namespace BaonWise.Models.ViewModels;

public class DashboardViewModel
{
    public StudentProfileViewModel Student { get; set; } = new();
    public CurrencySettingsViewModel Currency { get; set; } = new();

    // Row 1: Financial KPI cards
    public decimal WeeklyAllowance { get; set; }
    public decimal WeeklySpent { get; set; }
    public decimal WeeklyRemainingBalance => WeeklyAllowance - WeeklySpent;
    public int DaysLeftInWeek { get; set; }
    public decimal MonthlyIncome { get; set; }
    public decimal MonthlyExpenses { get; set; }
    public int MonthlyIncomeCount { get; set; }
    public int MonthlyExpenseCount { get; set; }

    // Row 2: Budget monitoring
    public SpendingGuidanceViewModel SpendingGuidance { get; set; } = new();
    public MonthlyBudgetLimitViewModel MonthlyBudgetLimit { get; set; } = new();

    // Row 3: Financial charts (Income vs Expenses & Expense Breakdown)
    public List<MonthlyCashFlowPoint> CashFlowSeries { get; set; } = new();
    public List<CategoryExpenseSlice> ExpenseBreakdown { get; set; } = new();

    // Row 4: Monthly Net Cash Flow & Daily Spending Trajectory
    public NetCashFlowSummaryViewModel NetCashFlow { get; set; } = new();
    public List<DailySpendingPoint> DailySpendingTrajectory { get; set; } = new();

    // Row 5: Recent 5 Transactions
    public List<TransactionItemViewModel> RecentTransactions { get; set; } = new();

    // Modal form binding
    public AddTransactionInputModel NewTransaction { get; set; } = new();
}

public class StudentProfileViewModel
{
    public string FullName { get; set; } = "Jamila";
    public string FirstName { get; set; } = "Jamila";
    public string Email { get; set; } = "jamila@student.edu.ph";
    public string ProgramAndYear { get; set; } = "BS Computer Science • 2nd Year";
    public string AvatarInitials { get; set; } = "J";
}

public class CurrencySettingsViewModel
{
    public string Code { get; set; } = "PHP";
    public string Symbol { get; set; } = "₱";
}

public class SpendingGuidanceViewModel
{
    public decimal SafeDailyLimit { get; set; }
    public decimal SpentToday { get; set; }
    public string StatusBadge { get; set; } = "On Pace";
    public string Headline { get; set; } = string.Empty;
    public string TipMessage { get; set; } = string.Empty;
}

public class MonthlyBudgetLimitViewModel
{
    public decimal LimitAmount { get; set; }
    public decimal SpentAmount { get; set; }
    public decimal RemainingAmount => LimitAmount - SpentAmount;
    public int PercentUsed => LimitAmount > 0 ? (int)Math.Round((SpentAmount / LimitAmount) * 100m) : 0;
    public string StatusLabel { get; set; } = "On Track";
    public string StatusTone { get; set; } = "success"; // success | warning | danger
}

public class MonthlyCashFlowPoint
{
    public string MonthLabel { get; set; } = string.Empty;
    public decimal Income { get; set; }
    public decimal Expenses { get; set; }
}

public class CategoryExpenseSlice
{
    public string Category { get; set; } = string.Empty;
    public decimal Amount { get; set; }
    public int Percentage { get; set; }
    public string ColorHex { get; set; } = "#456882";
}

public class NetCashFlowSummaryViewModel
{
    public decimal TotalInflow { get; set; }
    public decimal TotalOutflow { get; set; }
    public decimal NetAmount => TotalInflow - TotalOutflow;
    public decimal SavingsRatePercent => TotalInflow > 0 ? Math.Round((NetAmount / TotalInflow) * 100m, 1) : 0m;
    public string HealthLabel { get; set; } = "Healthy Surplus";
}

public class DailySpendingPoint
{
    public string DayLabel { get; set; } = string.Empty;
    public decimal Amount { get; set; }
}

public class TransactionItemViewModel
{
    public string Id { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public string CategoryIcon { get; set; } = "wallet";
    public DateTime Date { get; set; }
    public string Type { get; set; } = "expense"; // "income" | "expense"
    public decimal Amount { get; set; }
    public string? Notes { get; set; }
}

public class AddTransactionInputModel
{
    [Required]
    public string Type { get; set; } = "expense";

    [Required, StringLength(120)]
    public string Description { get; set; } = string.Empty;

    [Required, Range(0.01, 10000000)]
    public decimal Amount { get; set; }

    [Required]
    public string Category { get; set; } = "Food & Baon";

    [Required]
    public DateTime Date { get; set; } = DateTime.Today;

    [StringLength(200)]
    public string? Notes { get; set; }
}

/// <summary>
/// Shared ViewModel for Phase 2 preview pages using the unified BaonWise layout.
/// </summary>
public class ModulePreviewViewModel
{
    public StudentProfileViewModel Student { get; set; } = new();
    public string PageTitle { get; set; } = string.Empty;
    public string BreadcrumbLabel { get; set; } = string.Empty;
    public string Subtitle { get; set; } = string.Empty;
    public string PhaseNote { get; set; } = string.Empty;
    public List<TransactionItemViewModel> Transactions { get; set; } = new();
    public decimal WeeklyAllowance { get; set; }
    public decimal WeeklyRemaining { get; set; }
    public decimal MonthlyBudgetLimit { get; set; }
    public decimal MonthlyExpenses { get; set; }
}
