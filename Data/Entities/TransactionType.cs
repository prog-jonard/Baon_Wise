namespace BaonWise.Data.Entities;

/// <summary>
/// Money going out (Expense) or money coming in (Income).
/// In the database this is saved as the text "Expense" or "Income".
/// </summary>
public enum TransactionType
{
    Expense = 0,
    Income = 1
}
