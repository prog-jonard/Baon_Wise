namespace BaonWise.Data.Entities;

/// <summary>
/// One row = one student using BaonWise.
/// (Phase 2: this will be linked to the ASP.NET Core Identity login user.)
/// </summary>
public class Student
{
    public int Id { get; set; }                       // Primary key (auto number)

    public string FullName { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Program { get; set; } = string.Empty;   // e.g. "BS Computer Science"
    public int YearLevel { get; set; }                    // e.g. 2 for 2nd year

    // Navigation properties: "one student has many ..."
    public List<Transaction> Transactions { get; set; } = new();
    public List<WeeklyAllowance> WeeklyAllowances { get; set; } = new();
    public List<Budget> Budgets { get; set; } = new();
    public List<SavingsGoal> SavingsGoals { get; set; } = new();
}
