namespace BaonWise.Data.Entities;

/// <summary>
/// Something the student is saving for. The "Budgets &amp; Goals" page is still a preview,
/// so nothing in the UI reads this table yet - it is ready for when that page is built.
/// </summary>
public class SavingsGoal
{
    public int Id { get; set; }

    public string Name { get; set; } = string.Empty;   // e.g. "Emergency Fund"
    public decimal TargetAmount { get; set; }
    public decimal SavedAmount { get; set; }
    public DateTime? TargetDate { get; set; }          // optional deadline

    public int StudentId { get; set; }
    public Student Student { get; set; } = null!;
}
