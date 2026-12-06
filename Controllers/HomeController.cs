using System.Diagnostics;
using BaonWise.Models;
using BaonWise.Models.ViewModels;
using BaonWise.Services;
using Microsoft.AspNetCore.Mvc;

namespace BaonWise.Controllers;

public class HomeController : Controller
{
    // The service that talks to the database (injected by ASP.NET Core, see Program.cs)
    private readonly IFinanceService _financeService;

    public HomeController(IFinanceService financeService)
    {
        _financeService = financeService;
    }

    public IActionResult Index()
    {
        ViewData["ActiveNav"] = "Home";
        ViewData["Breadcrumb"] = "Home";
        return View(_financeService.GetDashboardViewModel());
    }

    [HttpPost]
    [ValidateAntiForgeryToken]
    public IActionResult AddTransaction([FromBody] AddTransactionInputModel input)
    {
        if (!ModelState.IsValid)
        {
            return BadRequest(new { success = false, message = "Please complete all required fields with valid values." });
        }

        var created = _financeService.AddTransaction(input);
        var updatedDashboard = _financeService.GetDashboardViewModel();
        return Ok(new
        {
            success = true,
            transaction = created,
            dashboard = updatedDashboard
        });
    }

    public IActionResult WeeklyBudget()
    {
        ViewData["ActiveNav"] = "WeeklyBudget";
        ViewData["Breadcrumb"] = "Weekly Budget";
        return View(_financeService.GetDashboardViewModel());
    }

    public IActionResult Transactions()
    {
        ViewData["ActiveNav"] = "Transactions";
        ViewData["Breadcrumb"] = "Transactions";
        return View(_financeService.GetDashboardViewModel());
    }

    public IActionResult BudgetsGoals()
    {
        ViewData["ActiveNav"] = "BudgetsGoals";
        ViewData["Breadcrumb"] = "Budgets & Goals";
        return View(_financeService.GetDashboardViewModel());
    }

    public IActionResult Analytics()
    {
        ViewData["ActiveNav"] = "Analytics";
        ViewData["Breadcrumb"] = "Analytics";
        return View(_financeService.GetDashboardViewModel());
    }

    public IActionResult Settings()
    {
        ViewData["ActiveNav"] = "Settings";
        ViewData["Breadcrumb"] = "Settings";
        return View(_financeService.GetDashboardViewModel());
    }

    public IActionResult Login()
    {
        ViewData["ActiveNav"] = "Login";
        ViewData["Breadcrumb"] = "Log In";
        return View();
    }

    public IActionResult Register()
    {
        ViewData["ActiveNav"] = "Register";
        ViewData["Breadcrumb"] = "Create Account";
        return View();
    }

    [ResponseCache(Duration = 0, Location = ResponseCacheLocation.None, NoStore = true)]
    public IActionResult Error()
    {
        return View(new ErrorViewModel { RequestId = Activity.Current?.Id ?? HttpContext.TraceIdentifier });
    }
}
