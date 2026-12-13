using BaonWise.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace BaonWise.Data;

/// <summary>
/// The DbContext is EF Core's "door" to the database.
/// Each DbSet below becomes one table in SQL Server.
/// </summary>
public class BaonWiseDbContext : DbContext
{
    public BaonWiseDbContext(DbContextOptions<BaonWiseDbContext> options) : base(options)
    {
    }

    public DbSet<Student> Students => Set<Student>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Transaction> Transactions => Set<Transaction>();
    public DbSet<WeeklyAllowance> WeeklyAllowances => Set<WeeklyAllowance>();
    public DbSet<Budget> Budgets => Set<Budget>();
    public DbSet<SavingsGoal> SavingsGoals => Set<SavingsGoal>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        // ---------- Student ----------
        modelBuilder.Entity<Student>(e =>
        {
            e.Property(s => s.FullName).HasMaxLength(100).IsRequired();
            e.Property(s => s.Email).HasMaxLength(150).IsRequired();
            e.Property(s => s.Program).HasMaxLength(100).IsRequired();
        });

        // ---------- Category ----------
        modelBuilder.Entity<Category>(e =>
        {
            e.Property(c => c.Name).HasMaxLength(60).IsRequired();
            e.Property(c => c.Icon).HasMaxLength(30).IsRequired();
            e.Property(c => c.Type).HasConversion<string>().HasMaxLength(10); // saved as "Expense"/"Income"
            e.HasIndex(c => c.Name).IsUnique();                                // no duplicate category names
        });

        // ---------- Transaction ----------
        modelBuilder.Entity<Transaction>(e =>
        {
            e.Property(t => t.Description).HasMaxLength(120).IsRequired();
            e.Property(t => t.Notes).HasMaxLength(200);
            e.Property(t => t.Amount).HasPrecision(18, 2);        // decimal(18,2) = money with 2 decimals
            e.Property(t => t.Date).HasColumnType("date");        // date only, no time
            e.Property(t => t.Type).HasConversion<string>().HasMaxLength(10);

            // A student has many transactions. Deleting a student deletes their transactions.
            e.HasOne(t => t.Student)
                .WithMany(s => s.Transactions)
                .HasForeignKey(t => t.StudentId)
                .OnDelete(DeleteBehavior.Cascade);

            // A category has many transactions. A category that is still used cannot be deleted.
            e.HasOne(t => t.Category)
                .WithMany(c => c.Transactions)
                .HasForeignKey(t => t.CategoryId)
                .OnDelete(DeleteBehavior.Restrict);

            // Speeds up "this student's transactions, newest first".
            e.HasIndex(t => new { t.StudentId, t.Date });
        });

        // ---------- WeeklyAllowance ----------
        modelBuilder.Entity<WeeklyAllowance>(e =>
        {
            e.Property(w => w.Amount).HasPrecision(18, 2);
            e.HasOne(w => w.Student)
                .WithMany(s => s.WeeklyAllowances)
                .HasForeignKey(w => w.StudentId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // ---------- Budget ----------
        modelBuilder.Entity<Budget>(e =>
        {
            e.Property(b => b.MonthlyLimit).HasPrecision(18, 2);
            e.HasOne(b => b.Student)
                .WithMany(s => s.Budgets)
                .HasForeignKey(b => b.StudentId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // ---------- SavingsGoal ----------
        modelBuilder.Entity<SavingsGoal>(e =>
        {
            e.Property(g => g.Name).HasMaxLength(100).IsRequired();
            e.Property(g => g.TargetAmount).HasPrecision(18, 2);
            e.Property(g => g.SavedAmount).HasPrecision(18, 2);
            e.Property(g => g.TargetDate).HasColumnType("date");
            e.HasOne(g => g.Student)
                .WithMany(s => s.SavingsGoals)
                .HasForeignKey(g => g.StudentId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        // ====================================================================
        // SEED DATA (HasData): inserted by `dotnet ef database update`.
        // Values must be fixed (no DateTime.Today here), so the sample
        // TRANSACTIONS are added by DemoDataSeeder instead (see that file).
        // ====================================================================
        modelBuilder.Entity<Student>().HasData(new Student
        {
            Id = 1,
            FullName = "Demo Student",
            Email = "demo@student.edu.ph",
            Program = "BS Computer Science",
            YearLevel = 2
        });

        modelBuilder.Entity<WeeklyAllowance>().HasData(
            new WeeklyAllowance { Id = 1, StudentId = 1, Amount = 2500m });

        modelBuilder.Entity<Budget>().HasData(
            new Budget { Id = 1, StudentId = 1, MonthlyLimit = 10000m });

        modelBuilder.Entity<SavingsGoal>().HasData(
            new SavingsGoal { Id = 1, StudentId = 1, Name = "Emergency Fund", TargetAmount = 5000m, SavedAmount = 1200m });

        // Categories: the names match the dropdown in the Add Transaction form.
        modelBuilder.Entity<Category>().HasData(
            // Expense categories
            new Category { Id = 1,  Name = "Food & Baon",       Icon = "utensils",   Type = TransactionType.Expense },
            new Category { Id = 2,  Name = "Transportation",    Icon = "bus",        Type = TransactionType.Expense },
            new Category { Id = 3,  Name = "School Supplies",   Icon = "book-open",  Type = TransactionType.Expense },
            new Category { Id = 4,  Name = "Snacks & Coffee",   Icon = "coffee",     Type = TransactionType.Expense },
            new Category { Id = 5,  Name = "Utilities & Load",  Icon = "smartphone", Type = TransactionType.Expense },
            new Category { Id = 6,  Name = "Housing & Dorm",    Icon = "home",       Type = TransactionType.Expense },
            new Category { Id = 7,  Name = "Personal & Org",    Icon = "shirt",      Type = TransactionType.Expense },
            new Category { Id = 8,  Name = "Other",             Icon = "receipt",    Type = TransactionType.Expense },
            // Income categories
            new Category { Id = 9,  Name = "Allowance",         Icon = "wallet",     Type = TransactionType.Income },
            new Category { Id = 10, Name = "Side Hustle",       Icon = "laptop",     Type = TransactionType.Income },
            new Category { Id = 11, Name = "Scholarship",       Icon = "coins",      Type = TransactionType.Income },
            new Category { Id = 12, Name = "Gift & Bonus",      Icon = "sparkles",   Type = TransactionType.Income });
    }
}
