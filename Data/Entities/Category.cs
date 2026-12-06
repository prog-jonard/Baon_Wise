namespace BaonWise.Data.Entities;

/// <summary>
/// A spending or income category, e.g. "Food &amp; Baon" (expense) or "Allowance" (income).
/// Categories are shared by all students.
/// </summary>
public class Category
{
    public int Id { get; set; }

    public string Name { get; set; } = string.Empty;

    // Name of the icon the UI draws next to the category (see Views/Shared/_Icon.cshtml).
    public string Icon { get; set; } = "receipt";

    // Is this an expense category or an income category?
    public TransactionType Type { get; set; }

    public List<Transaction> Transactions { get; set; } = new();
}
