using BaonWise.Data;
using BaonWise.Services;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

// Add MVC services
builder.Services.AddControllersWithViews();

// Connect EF Core to SQL Server. The connection string is in appsettings.json ("DefaultConnection").
builder.Services.AddDbContext<BaonWiseDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection")));

// Real finance service that uses the database.
// "Scoped" = one new service (and one DbContext) per web request.
builder.Services.AddScoped<IFinanceService, FinanceService>();

// The old fake-data service is no longer used. You can delete
// Services/MockFinanceService.cs and Services/IMockFinanceService.cs.
// builder.Services.AddSingleton<IMockFinanceService, MockFinanceService>();

var app = builder.Build();

// Add sample transactions the first time the app runs (does nothing if the table already has rows).
using (var scope = app.Services.CreateScope())
{
    try
    {
        var db = scope.ServiceProvider.GetRequiredService<BaonWiseDbContext>();
        DemoDataSeeder.Seed(db);
    }
    catch (Exception ex)
    {
        // Most common cause: the database/tables do not exist yet.
        var logger = scope.ServiceProvider.GetRequiredService<ILogger<Program>>();
        logger.LogWarning(ex, "Could not add demo data. Did you run 'dotnet ef database update'?");
    }
}

if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Home/Error");
    app.UseHsts();
}

app.UseHttpsRedirection();
app.UseStaticFiles();

app.UseRouting();

app.UseAuthorization();

app.MapControllerRoute(
    name: "default",
    pattern: "{controller=Home}/{action=Index}/{id?}");

app.Run();
