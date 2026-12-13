namespace BaonWise.Data.Entities;

/// <summary>
/// How much baon (allowance) the student gets every week.
/// The dashboard uses this to compute "Remaining Balance" and the safe daily limit.
/// </summary>
public class WeeklyAllowance
{
    public int Id { get; set; }

    public decimal Amount { get; set; }   // e.g. 2500.00

    public int StudentId { get; set; }
    public Student Student { get; set; } = null!;
}
