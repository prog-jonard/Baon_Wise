using BaonWise.Models.ViewModels;

namespace BaonWise.Services;

/// <summary>
/// What the controllers need from the "finance" layer.
/// The real implementation (FinanceService) reads/writes SQL Server through EF Core.
/// </summary>
public interface IFinanceService
{
    DashboardViewModel GetDashboardViewModel();
    ModulePreviewViewModel GetModulePreview(string moduleName);
    IReadOnlyList<TransactionItemViewModel> GetAllTransactions();
    TransactionItemViewModel AddTransaction(AddTransactionInputModel input);
}
