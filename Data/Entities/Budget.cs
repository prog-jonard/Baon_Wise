namespace BaonWise.Data.Entities;

/// <summary>
/// The student's monthly spending limit (the "Monthly Budget" card on the dashboard).
/// </summary>
public class Budget
{
    public int Id { get; set; }

    public decimal MonthlyLimit { get; set; }   // e.g. 10000.00

    public int StudentId { get; set; }
    public Student Student { get; set; } = null!;
}
