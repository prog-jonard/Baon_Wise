namespace BaonWise.Data.Entities;

/// <summary>
/// One expense or income entry (what the "Add Transaction" form saves).
/// </summary>
public class Transaction
{
    public int Id { get; set; }

    public string Description { get; set; } = string.Empty;   // e.g. "Lunch & Bottled Water"
    public decimal Amount { get; set; }                       // always positive; Type tells if it is in or out
    public DateTime Date { get; set; }                        // only the date part is stored
    public TransactionType Type { get; set; }
    public string? Notes { get; set; }                        // optional note

    // Foreign keys + navigation properties
    public int StudentId { get; set; }
    public Student Student { get; set; } = null!;

    public int CategoryId { get; set; }
    public Category Category { get; set; } = null!;
}
