(function () {
    "use strict";

    const STORAGE_KEY = "baonwise_state_v2";

    // Supported currencies (PHP default; no fabricated exchange rate conversion)
    const CURRENCIES = {
        PHP: { symbol: "₱" },
        USD: { symbol: "$" },
        EUR: { symbol: "€" },
        GBP: { symbol: "£" },
        JPY: { symbol: "¥" },
        CAD: { symbol: "C$" },
        AUD: { symbol: "A$" }
    };

    const DEFAULT_CATEGORIES = {
        expense: [
            { name: "Food & Groceries", color: "#456882", archived: false },
            { name: "Transportation", color: "#604536", archived: false },
            { name: "Education", color: "#9BB4C8", archived: false },
            { name: "Housing & Rent", color: "#B68D6A", archived: false },
            { name: "Bills & Utilities", color: "#4D9470", archived: false },
            { name: "Health & Wellness", color: "#D6A04B", archived: false },
            { name: "Shopping", color: "#827568", archived: false },
            { name: "Entertainment", color: "#5C7D99", archived: false },
            { name: "Personal Expenses", color: "#7B5E4E", archived: false },
            { name: "Others", color: "#9AA5B1", archived: false }
        ],
        income: [
            { name: "Allowance", color: "#4D9470", archived: false },
            { name: "Salary", color: "#456882", archived: false },
            { name: "Freelance Income", color: "#9BB4C8", archived: false },
            { name: "Business Income", color: "#604536", archived: false },
            { name: "Gifts & Other Income", color: "#D6A04B", archived: false }
        ]
    };

    const CHART_PALETTE = ["#456882", "#604536", "#9BB4C8", "#B68D6A", "#4D9470", "#D6A04B", "#C65D5D"];

    const app = {
        state: null,
        charts: {},
        weekOffset: 0,
        notifFilter: "all",
        pendingCsvRows: [],
        confirmCallback: null
    };

    /* ================= UTILITIES ================= */
    function escapeHtml(text) {
        if (text == null) return "";
        return String(text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function toIsoDate(dateObj) {
        const d = new Date(dateObj);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }

    function parseLocalDate(str) {
        if (!str) return new Date();
        const [y, m, d] = String(str).slice(0, 10).split("-").map(Number);
        return new Date(y, (m || 1) - 1, d || 1);
    }

    function formatDisplayDate(isoStr) {
        const d = parseLocalDate(isoStr);
        const fmt = app.state?.preferences?.dateFormat || "MMM dd, yyyy";
        if (fmt === "yyyy-MM-dd") return toIsoDate(d);
        if (fmt === "dd/MM/yyyy") {
            return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
        }
        return d.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" });
    }

    function getCurrencyMeta() {
        const code = app.state?.currencyCode || "PHP";
        return CURRENCIES[code] || CURRENCIES.PHP;
    }

    function formatMoney(amount, withPlus = false, maskIfHidden = true) {
        if (maskIfHidden && app.state?.preferences?.hideBalances) {
            return `${getCurrencyMeta().symbol}••••`;
        }
        const meta = getCurrencyMeta();
        const code = app.state?.currencyCode || "PHP";
        const num = Number(amount || 0);
        const decimals = code === "JPY" ? 0 : 2;
        const absFormatted = Math.abs(num).toLocaleString("en-US", {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals
        });
        if (num < 0) return `-${meta.symbol}${absFormatted}`;
        if (withPlus && num > 0) return `+${meta.symbol}${absFormatted}`;
        return `${meta.symbol}${absFormatted}`;
    }

    function isStudentAccount(accountType) {
        return accountType === "Student" || accountType === "Working Student";
    }

    function showToast(message, tone = "info") {
        const container = document.getElementById("bwToastContainer");
        if (!container) return;
        const toast = document.createElement("div");
        toast.className = `bw-toast is-${tone}`;
        toast.textContent = message;
        container.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = "0";
            toast.style.transition = "opacity 0.25s ease";
            setTimeout(() => toast.remove(), 250);
        }, 3200);
    }

    function openModal(id) {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.add("is-open");
        el.setAttribute("aria-hidden", "false");
    }

    function closeModal(id) {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.remove("is-open");
        el.setAttribute("aria-hidden", "true");
    }

    function closeAllModals() {
        document.querySelectorAll(".bw-modal-backdrop.is-open").forEach((m) => {
            m.classList.remove("is-open");
            m.setAttribute("aria-hidden", "true");
        });
    }

    function openConfirmModal(title, message, onConfirm) {
        const titleEl = document.getElementById("bwConfirmTitle");
        const msgEl = document.getElementById("bwConfirmMessage");
        if (titleEl) titleEl.textContent = title;
        if (msgEl) msgEl.textContent = message;
        app.confirmCallback = onConfirm;
        openModal("bwConfirmModalBackdrop");
    }

    // Accurate, unrounded threshold evaluation
    function getBudgetStatus(spent, limit) {
        if (!limit || limit <= 0) return { pct: 0, exactPct: 0, label: "No Active Budget", tone: "slate" };
        const exactPct = (spent / limit) * 100;
        const pct = Math.round(exactPct);
        if (exactPct > 100) return { pct, exactPct, label: "Over Budget", tone: "danger" };
        if (exactPct === 100) return { pct: 100, exactPct, label: "Limit Reached", tone: "danger" };
        if (exactPct >= 80) return { pct, exactPct, label: "Approaching Limit", tone: "warning" };
        return { pct, exactPct, label: "Healthy", tone: "success" };
    }

    /* ================= STATE MANAGEMENT ================= */
    function readInitialServerState() {
        const el = document.getElementById("baonwiseInitialState");
        if (!el) return null;
        try { return JSON.parse(el.textContent); } catch { return null; }
    }

    function cloneDefaultCategories() {
        return {
            expense: DEFAULT_CATEGORIES.expense.map((c) => ({ ...c })),
            income: DEFAULT_CATEGORIES.income.map((c) => ({ ...c }))
        };
    }

    function normalizeCategoryList(list, type) {
        if (!Array.isArray(list) || list.length === 0) return DEFAULT_CATEGORIES[type].map((c) => ({ ...c }));
        return list.map((item, idx) => typeof item === "string"
            ? { name: item, color: CHART_PALETTE[idx % CHART_PALETTE.length], archived: false }
            : { name: item.name, color: item.color || CHART_PALETTE[idx % CHART_PALETTE.length], archived: Boolean(item.archived) });
    }

    function createDefaultStateFromServer(serverData) {
        const student = serverData?.student || {};
        const txs = (serverData?.allTransactions || []).map((t) => ({
            id: t.id,
            description: t.description,
            category: t.category === "Food & Baon" ? "Food & Groceries" : (t.category === "School Supplies" ? "Education" : t.category),
            date: String(t.date).slice(0, 10),
            type: t.type,
            amount: Number(t.amount),
            notes: t.notes || ""
        }));

        return {
            isCustomProfile: false,
            student: {
                fullName: student.fullName || "J",
                preferredName: student.firstName || "J",
                email: student.email || "student@baonwise.ph",
                mobileNumber: "",
                accountType: student.accountType || "Student",
                school: student.school || "State University",
                course: student.course || "BS Computer Science",
                yearLevel: student.yearLevel || "2nd Year",
                occupation: "",
                incomeSource: "Allowance",
                incomeFrequency: "weekly",
                avatarDataUrl: ""
            },
            budgetConfig: {
                period: "weekly",
                customDays: 14,
                weekStartDay: 1,
                autoRenew: true,
                carryUnused: false
            },
            weeklyAllowance: Number(serverData?.weeklyAllowance ?? 2500),
            monthlyLimit: Number(serverData?.monthlyBudgetLimit?.limitAmount ?? 10000),
            schoolDays: Array.isArray(serverData?.schoolDays) ? serverData.schoolDays : [1, 2, 3, 4, 5],
            currencyCode: localStorage.getItem("baonwise_currency") || "PHP",
            themePreference: localStorage.getItem("baonwise_theme_pref") || "light",
            preferences: {
                dateFormat: "MMM dd, yyyy",
                timezone: "Asia/Manila",
                reducedMotion: false,
                hideBalances: false
            },
            savingsPlan: {
                enabled: true,
                paused: false,
                mode: "percentage",
                value: 10,
                emergencyTarget: 5000,
                contributionFrequency: "weekly",
                suggestUnusedTransfer: true,
                showOnDashboard: true
            },
            categories: cloneDefaultCategories(),
            transactions: txs,
            categoryBudgets: [
                { id: "cb-1", category: "Food & Groceries", limit: 3500 },
                { id: "cb-2", category: "Transportation", limit: 1500 }
            ],
            savingsGoals: [
                {
                    id: "sg-1",
                    name: "Emergency Fund",
                    targetAmount: 5000,
                    currentAmount: 1800,
                    plannedContribution: 250,
                    targetDate: "",
                    isEmergency: true,
                    archived: false,
                    history: [
                        { date: toIsoDate(new Date()), type: "deposit", amount: 1800, note: "Initial balance" }
                    ]
                }
            ],
            notifPrefs: {
                inApp: true,
                daily: true,
                weekly: true,
                budget: true,
                bills: true,
                goals: true,
                summaries: false,
                hideAmounts: false,
                preferredTime: "08:00",
                quietHours: "22:00 – 07:00",
                smsOptIn: false
            },
            notifications: []
        };
    }

    function saveState() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(app.state));
        } catch (err) {
            console.error("Could not save state:", err);
        }
    }

    function loadState() {
        const serverData = readInitialServerState();
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && parsed.student) {
                    const def = createDefaultStateFromServer(serverData);
                    app.state = {
                        ...def,
                        ...parsed,
                        student: { ...def.student, ...parsed.student },
                        budgetConfig: { ...def.budgetConfig, ...(parsed.budgetConfig || {}) },
                        preferences: { ...def.preferences, ...(parsed.preferences || {}) },
                        savingsPlan: { ...def.savingsPlan, ...(parsed.savingsPlan || {}) },
                        notifPrefs: { ...def.notifPrefs, ...(parsed.notifPrefs || {}) },
                        categories: {
                            expense: normalizeCategoryList(parsed.categories?.expense, "expense"),
                            income: normalizeCategoryList(parsed.categories?.income, "income")
                        }
                    };
                    return;
                }
            }
        } catch {
            // Fallback
        }
        app.state = createDefaultStateFromServer(serverData);
        saveState();
    }

    /* ================= THEME & CHROME SYNC ================= */
    function resolveEffectiveTheme(pref) {
        if (pref === "system") {
            return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
        }
        return pref === "dark" ? "dark" : "light";
    }

    function applyTheme(pref) {
        if (app.state) {
            app.state.themePreference = pref;
            saveState();
        }
        localStorage.setItem("baonwise_theme_pref", pref);
        document.documentElement.setAttribute("data-theme", resolveEffectiveTheme(pref));
        document.documentElement.setAttribute("data-reduced-motion", String(Boolean(app.state?.preferences?.reducedMotion)));
        renderPageCharts();
    }

    function syncProfileChrome() {
        const s = app.state?.student || { preferredName: "J", accountType: "Student" };
        const name = (s.preferredName || "J").trim();
        const initials = name.slice(0, 2).toUpperCase();
        const subtitle = isStudentAccount(s.accountType)
            ? ([s.course, s.yearLevel].filter(Boolean).join(" • ") || s.accountType)
            : (s.occupation || s.accountType || "Personal Account");

        document.querySelectorAll(".js-student-name").forEach((el) => { el.textContent = name; });
        document.querySelectorAll(".js-student-program").forEach((el) => { el.textContent = subtitle; });
        document.querySelectorAll(".js-student-role").forEach((el) => {
            el.textContent = s.accountType || "Student";
        });

        document.querySelectorAll(".js-student-avatar").forEach((el) => {
            if (s.avatarDataUrl) {
                el.innerHTML = `<img src="${s.avatarDataUrl}" alt="${escapeHtml(name)}" />`;
            } else {
                el.textContent = initials;
            }
        });

        const meta = getCurrencyMeta();
        document.querySelectorAll(".js-currency-symbol").forEach((el) => { el.textContent = meta.symbol; });
        const curSel = document.getElementById("globalCurrencySelect");
        if (curSel) curSel.value = app.state?.currencyCode || "PHP";
    }

    /* ================= CALCULATIONS ================= */
    function computePlannedSavings(baseAmount) {
        const sp = app.state?.savingsPlan;
        if (!sp || !sp.enabled || sp.paused || baseAmount <= 0 || sp.value <= 0) return 0;
        if (sp.mode === "percentage") {
            return Number((baseAmount * (Math.min(100, sp.value) / 100)).toFixed(2));
        }
        return Math.min(baseAmount, Number(sp.value));
    }

    function getWeekBounds(offsetWeeks = 0) {
        const today = new Date();
        const todayZero = new Date(today.getFullYear(), today.getMonth(), today.getDate());
        const weekStartDay = Number(app.state?.budgetConfig?.weekStartDay ?? 1);
        const diff = (todayZero.getDay() - weekStartDay + 7) % 7;
        const start = new Date(todayZero);
        start.setDate(todayZero.getDate() - diff + offsetWeeks * 7);
        const end = new Date(start);
        end.setDate(start.getDate() + 6);
        return { start, end, todayZero };
    }

    function computeWeeklyMetrics(offsetWeeks = 0) {
        const { start, end, todayZero } = getWeekBounds(offsetWeeks);
        const startIso = toIsoDate(start);
        const endIso = toIsoDate(end);
        const todayIso = toIsoDate(todayZero);

        const weekExpenses = app.state.transactions.filter(
            (t) => t.type === "expense" && t.date >= startIso && t.date <= endIso
        );
        const weeklySpent = weekExpenses.reduce((sum, t) => sum + t.amount, 0);
        const spentToday = weekExpenses.filter((t) => t.date === todayIso).reduce((sum, t) => sum + t.amount, 0);
        const weeklyAllowance = Number(app.state.weeklyAllowance || 0);
        const plannedSavings = computePlannedSavings(weeklyAllowance);
        const spendableBudget = Math.max(0, weeklyAllowance - plannedSavings);
        const weeklyRemaining = spendableBudget - weeklySpent;

        const schoolDays = app.state.schoolDays || [];
        const days = Array.from({ length: 7 }, (_, idx) => {
            const d = new Date(start);
            d.setDate(start.getDate() + idx);
            const iso = toIsoDate(d);
            const dow = d.getDay();
            const isSchoolDay = schoolDays.includes(dow);
            const isToday = iso === todayIso;
            const isPast = d < todayZero;
            const daySpent = weekExpenses.filter((t) => t.date === iso).reduce((sum, t) => sum + t.amount, 0);
            return { date: d, iso, dow, isSchoolDay, isToday, isPast, daySpent };
        });

        const remainingApplicableDays = days.filter((d) => d.isSchoolDay && !d.isPast).length;
        const isApplicableToday = schoolDays.includes(todayZero.getDay());
        const isStudent = isStudentAccount(app.state.student.accountType);
        const dayNoun = isStudent ? "school day(s)" : "budget day(s)";

        const spentBeforeToday = offsetWeeks === 0 ? (weeklySpent - spentToday) : weeklySpent;
        const remainingBeforeToday = spendableBudget - spentBeforeToday;

        let dailyAllowance = 0;
        let remainingToday = 0;
        let statusNote = "";
        let badge = "On Pace";
        let headline = "";
        let tip = "";

        if (weeklyAllowance <= 0) {
            statusNote = "No active budget set";
            badge = "No Active Budget";
            headline = "Set a budget to unlock daily guidance";
            tip = "Configure your budget amount in Weekly Budget or Settings to calculate your daily target.";
        } else if (schoolDays.length === 0) {
            statusNote = `No applicable ${dayNoun} selected`;
            badge = "Setup Needed";
            headline = `Select your active ${isStudent ? "school" : "budget"} days`;
            tip = "Choose at least one active day so BaonWise can divide your remaining spendable budget.";
        } else if (weeklyRemaining <= 0) {
            statusNote = weeklyRemaining < 0 ? "Budget exceeded" : "Zero remaining";
            badge = weeklyRemaining < 0 ? "Over Budget" : "Zero Remaining";
            headline = weeklyRemaining < 0 ? "Budget limit exceeded" : "No spendable budget remaining";
            tip = weeklyRemaining < 0
                ? `You are over your spendable budget by ${formatMoney(Math.abs(weeklyRemaining), false, false)}. Pause optional spending.`
                : "Your spendable budget for this period is fully allocated.";
        } else if (remainingApplicableDays === 0) {
            statusNote = `No remaining ${dayNoun}`;
            badge = "Period Complete";
            headline = `No remaining ${dayNoun} this week`;
            tip = `You still have ${formatMoney(weeklyRemaining, false, false)} remaining. Consider moving unused funds into a savings goal.`;
        } else {
            dailyAllowance = Math.max(0, remainingBeforeToday / remainingApplicableDays);
            remainingToday = Math.max(0, dailyAllowance - spentToday);
            if (offsetWeeks === 0 && !isApplicableToday) {
                badge = "Off Day";
                headline = `${formatMoney(dailyAllowance, false, false)} per remaining day`;
                tip = `Today is marked as a non-${isStudent ? "school" : "working"} day. Keep spending minimal to protect your ${formatMoney(weeklyRemaining, false, false)} balance.`;
            } else if (offsetWeeks === 0 && spentToday > dailyAllowance) {
                badge = "Overspending";
                headline = `Daily target exceeded (${formatMoney(dailyAllowance, false, false)} limit)`;
                tip = `You spent ${formatMoney(spentToday, false, false)} today. Focus on essentials across your remaining ${remainingApplicableDays} ${dayNoun}.`;
            } else if (app.state.student.incomeFrequency === "irregular") {
                badge = "Irregular Income";
                headline = `${formatMoney(dailyAllowance, false, false)} recommended today`;
                tip = `With irregular income, keeping a buffer is key. You have ${formatMoney(remainingToday, false, false)} left in today's suggested limit.`;
            } else {
                badge = "On Pace";
                headline = `${formatMoney(dailyAllowance, false, false)} recommended today`;
                tip = `You've spent ${formatMoney(spentToday, false, false)} today with ${formatMoney(remainingToday, false, false)} left in today's limit across ${remainingApplicableDays} ${dayNoun}.`;
            }
            statusNote = `Across ${remainingApplicableDays} remaining ${dayNoun}`;
        }

        return {
            start, end, days, weeklyAllowance, plannedSavings, spendableBudget,
            weeklySpent, weeklyRemaining, spentToday, remainingToday,
            remainingSchoolDays: remainingApplicableDays, dailyAllowance,
            expenseCount: weekExpenses.length, statusNote, badge, headline, tip
        };
    }

    function computeMonthlyMetrics() {
        const now = new Date();
        const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
        const monthlyTxs = app.state.transactions.filter((t) => t.date.startsWith(ym));
        const incomeTxs = monthlyTxs.filter((t) => t.type === "income");
        const expenseTxs = monthlyTxs.filter((t) => t.type === "expense");
        const monthlyIncome = incomeTxs.reduce((s, t) => s + t.amount, 0);
        const monthlyExpenses = expenseTxs.reduce((s, t) => s + t.amount, 0);
        return {
            monthlyTxs, incomeTxs, expenseTxs,
            monthlyIncome, monthlyExpenses,
            incomeCount: incomeTxs.length,
            expenseCount: expenseTxs.length,
            budgetStatus: getBudgetStatus(monthlyExpenses, app.state.monthlyLimit)
        };
    }

    /* ================= RULE-BASED ADVICE & NOTIFICATIONS ================= */
    function generateDailyAdvice() {
        const weekly = computeWeeklyMetrics(0);
        const monthly = computeMonthlyMetrics();
        const s = app.state.student;
        const name = s.preferredName || "J";
        const txs = app.state.transactions;

        if (txs.length === 0) {
            return { tag: "Getting Started", text: `Hi, ${name}! Record your first income or expense and set a budget to receive tailored financial guidance.` };
        }
        if (app.state.monthlyLimit > 0 && monthly.budgetStatus.exactPct >= 100) {
            return { tag: "Budget Alert", text: `Hi, ${name}! You've reached ${Math.round(monthly.budgetStatus.exactPct)}% of your monthly budget. Pause optional purchases and review upcoming bills.` };
        }
        if (app.state.monthlyLimit > 0 && monthly.budgetStatus.exactPct >= 80) {
            return { tag: "Approaching Limit", text: `Hi, ${name}! You've used ${Math.round(monthly.budgetStatus.exactPct)}% of your budget. Review your upcoming expenses before making optional purchases.` };
        }
        if (s.incomeFrequency === "irregular") {
            return { tag: "Irregular Income", text: "Your recorded income is currently irregular. Consider keeping a portion available in your emergency fund for future essential expenses." };
        }

        // Largest category insight
        const cats = {};
        weekly.expenseCount > 0 && app.state.transactions
            .filter((t) => t.type === "expense" && t.date >= toIsoDate(weekly.start) && t.date <= toIsoDate(weekly.end))
            .forEach((t) => { cats[t.category] = (cats[t.category] || 0) + t.amount; });
        const topCat = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];
        if (topCat && weekly.weeklySpent > 0 && (topCat[1] / weekly.weeklySpent) >= 0.45) {
            return { tag: "Category Insight", text: `Your ${topCat[0].toLowerCase()} expenses are your largest spending category this week.` };
        }

        if (isStudentAccount(s.accountType)) {
            if (weekly.remainingSchoolDays > 0 && weekly.weeklyRemaining > 0 && weekly.weeklyRemaining < weekly.weeklyAllowance * 0.3) {
                return { tag: "School-Day Pacing", text: `You still have ${weekly.remainingSchoolDays} school day(s) remaining. Make sure to reserve enough money for transportation and meals.` };
            }
            return {
                tag: s.accountType === "Working Student" ? "Work & Study Balance" : "Allowance Habit",
                text: s.accountType === "Working Student"
                    ? "Separate your essential school and commute costs from work income, and set aside a steady share for savings."
                    : "Setting aside your transportation fare first helps protect your daily meal budget and leaves room for savings."
            };
        }

        if (s.accountType === "Employed") {
            return { tag: "Payday Planning", text: "Review your remaining budget and upcoming recurring bills before your next payday arrives." };
        }
        if (s.accountType === "Freelancer / Self-employed" || s.accountType === "Business Owner") {
            return { tag: "Cash Flow Buffer", text: "Reserve a fixed percentage of every client or business payout to keep essential expenses covered during quieter weeks." };
        }
        return { tag: "Smart Habit", text: "Review your top spending categories weekly and move unused budget into a savings goal." };
    }

    function evaluateNotifications() {
        const prefs = app.state.notifPrefs || {};
        if (prefs.inApp === false) {
            app.state.notifications = [];
            renderNotifications();
            return;
        }

        const monthly = computeMonthlyMetrics();
        const weekly = computeWeeklyMetrics(0);
        const existingMap = new Map((app.state.notifications || []).map((n) => [n.key, n]));
        const nowTime = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
        const hideAmt = Boolean(prefs.hideAmounts);
        const amtText = (val) => hideAmt ? "•••" : formatMoney(val, false, false);

        const candidates = [];
        const ymKey = `${new Date().getFullYear()}-${new Date().getMonth() + 1}`;

        if (prefs.weekly && weekly.weeklyAllowance <= 0) {
            candidates.push({
                key: "weekly-not-set",
                category: "reminders",
                title: "Budget not configured",
                message: "Set your budget amount in Weekly Budget or Settings to unlock daily pacing.",
                href: "/Home/WeeklyBudget",
                time: nowTime
            });
        }

        if (prefs.daily && weekly.dailyAllowance > 0 && weekly.spentToday > weekly.dailyAllowance) {
            candidates.push({
                key: `daily-exceeded-${toIsoDate(new Date())}`,
                category: "budget",
                title: "Daily target exceeded",
                message: `Today's spend (${amtText(weekly.spentToday)}) passed your ${amtText(weekly.dailyAllowance)} target.`,
                href: "/Home/WeeklyBudget",
                time: nowTime
            });
        }

        if (prefs.budget && app.state.monthlyLimit > 0) {
            const exact = monthly.budgetStatus.exactPct;
            if (exact > 100) {
                candidates.push({
                    key: `monthly-over-${ymKey}`,
                    category: "budget",
                    title: "Over Monthly Budget",
                    message: `You've used ${Math.round(exact)}% of your ${amtText(app.state.monthlyLimit)} monthly limit.`,
                    href: "/Home/BudgetsGoals",
                    time: nowTime
                });
            } else if (exact === 100) {
                candidates.push({
                    key: `monthly-reached-${ymKey}`,
                    category: "budget",
                    title: "Monthly Limit Reached",
                    message: `You've reached 100% of your ${amtText(app.state.monthlyLimit)} monthly limit.`,
                    href: "/Home/BudgetsGoals",
                    time: nowTime
                });
            } else if (exact >= 80) {
                candidates.push({
                    key: `monthly-approaching-${ymKey}`,
                    category: "budget",
                    title: "Approaching Budget Limit",
                    message: `You've used ${Math.round(exact)}% of your monthly limit. Review upcoming expenses.`,
                    href: "/Home/BudgetsGoals",
                    time: nowTime
                });
            }
        }

        if (prefs.goals) {
            (app.state.savingsGoals || []).filter((g) => !g.archived).forEach((g) => {
                if (g.targetAmount > 0) {
                    const pct = (g.currentAmount / g.targetAmount) * 100;
                    [100, 75, 50, 25].some((m) => {
                        if (pct >= m) {
                            candidates.push({
                                key: `goal-milestone-${g.id}-${m}`,
                                category: "savings",
                                title: m === 100 ? "Savings goal completed!" : `${m}% Savings Milestone`,
                                message: `"${g.name}" reached ${m}% (${amtText(g.currentAmount)} of ${amtText(g.targetAmount)}).`,
                                href: "/Home/BudgetsGoals",
                                time: nowTime
                            });
                            return true;
                        }
                        return false;
                    });
                }
            });
        }

        if (app.state.isCustomProfile) {
            candidates.push({
                key: "account-session-active",
                category: "account",
                title: "Personalized workspace active",
                message: `Signed in as ${app.state.student.preferredName} (${app.state.student.accountType}).`,
                href: "/Home/Settings",
                time: nowTime
            });
        }

        app.state.notifications = candidates.map((c) => {
            const prev = existingMap.get(c.key);
            return prev ? { ...c, read: prev.read, dismissed: prev.dismissed, time: prev.time || c.time } : { ...c, read: false, dismissed: false };
        });
        saveState();
        renderNotifications();
    }

    function renderNotifications() {
        const listEl = document.getElementById("notificationList");
        const badgeEl = document.getElementById("notifUnreadBadge");
        const countEl = document.getElementById("notifCountText");
        if (!listEl || !badgeEl || !countEl) return;

        const allVisible = (app.state.notifications || []).filter((n) => !n.dismissed);
        const unreadCount = allVisible.filter((n) => !n.read).length;

        badgeEl.textContent = String(unreadCount);
        badgeEl.hidden = unreadCount === 0;
        countEl.textContent = `${unreadCount} unread`;

        const filtered = allVisible.filter((n) => {
            if (app.notifFilter === "unread") return !n.read;
            if (app.notifFilter !== "all") return n.category === app.notifFilter;
            return true;
        });

        if (filtered.length === 0) {
            listEl.innerHTML = `<div class="bw-notif-empty">No notifications in this view.</div>`;
            return;
        }

        listEl.innerHTML = filtered.map((n) => `
            <div class="bw-notif-item ${n.read ? "" : "is-unread"}" data-href="${escapeHtml(n.href || "/")}" data-key="${escapeHtml(n.key)}">
                <div class="bw-notif-item-body">
                    <div class="bw-notif-item-title">${escapeHtml(n.title)}</div>
                    <div class="bw-notif-item-msg">${escapeHtml(n.message)}</div>
                    <div class="bw-notif-time">${escapeHtml(n.time || "")} • ${escapeHtml(n.category)}</div>
                </div>
                <div class="bw-notif-item-actions">
                    ${!n.read ? `<button type="button" class="bw-notif-mini-btn js-notif-read" data-key="${escapeHtml(n.key)}" title="Mark as read" aria-label="Mark as read">&#10003;</button>` : ""}
                    <button type="button" class="bw-notif-mini-btn js-notif-dismiss" data-key="${escapeHtml(n.key)}" title="Dismiss" aria-label="Dismiss">&times;</button>
                </div>
            </div>
        `).join("");
    }

    /* ================= CHARTS HELPER ================= */
    function getChartColors() {
        const isDark = document.documentElement.getAttribute("data-theme") === "dark";
        return {
            text: isDark ? "#f3f0ea" : "#28343E",
            muted: isDark ? "#b0a497" : "#827568",
            grid: isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(40, 52, 62, 0.07)",
            slate: "#456882",
            dusty: "#9BB4C8",
            espresso: "#604536",
            cardBg: isDark ? "#1f262d" : "#FFFFFF"
        };
    }

    function destroyChart(key) {
        if (app.charts[key]) {
            app.charts[key].destroy();
            app.charts[key] = null;
        }
    }

    function renderPageCharts() {
        if (typeof Chart === "undefined") return;
        const page = document.body.getAttribute("data-page");
        if (page === "Home") renderHomeCharts();
        if (page === "Analytics") renderAnalyticsPage();
    }

    /* ================= HOME PAGE ================= */
    function renderHomePage() {
        const s = app.state.student;
        const greetingEl = document.getElementById("welcomeGreeting");
        if (greetingEl) greetingEl.textContent = `Hi, ${s.preferredName || "J"}!`;

        const weekly = computeWeeklyMetrics(0);
        const monthly = computeMonthlyMetrics();
        const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
        const dayWord = isStudentAccount(s.accountType) ? "school day(s)" : "budget day(s)";

        setTxt("kpiBudgetPeriodPill", `Active ${app.state.budgetConfig.period} budget`.replace(/^\w/, (c) => c.toUpperCase()));
        setTxt("kpiWeeklyAllowance", formatMoney(weekly.weeklyAllowance));
        setTxt("kpiWeeklyRemaining", formatMoney(weekly.weeklyRemaining));
        setTxt("kpiDaysLeftText", `${weekly.remainingSchoolDays} ${dayWord} left this week`);
        setTxt("kpiMonthlyIncome", formatMoney(monthly.monthlyIncome));
        setTxt("kpiIncomeCount", `${monthly.incomeCount} inflow log(s) this month`);
        setTxt("kpiMonthlyExpenses", formatMoney(monthly.monthlyExpenses));
        setTxt("kpiExpenseCount", `${monthly.expenseCount} expense log(s) this month`);

        setTxt("guidanceHeadline", weekly.headline);
        setTxt("guidanceTipText", weekly.tip);
        setTxt("guidanceStatusBadge", weekly.badge);
        setTxt("guidanceSafeLimit", formatMoney(weekly.dailyAllowance));
        setTxt("guidanceSpentToday", formatMoney(weekly.spentToday));
        setTxt("guidanceRemainingToday", formatMoney(weekly.remainingToday));

        const b = monthly.budgetStatus;
        setTxt("budgetLimitSpent", formatMoney(monthly.monthlyExpenses));
        setTxt("budgetLimitCap", formatMoney(app.state.monthlyLimit));
        setTxt("budgetLimitPercentText", `${b.pct}% of budget used`);
        const rem = app.state.monthlyLimit - monthly.monthlyExpenses;
        setTxt("budgetLimitRemainingText", rem >= 0 ? `Remaining: ${formatMoney(rem)}` : `Over by: ${formatMoney(Math.abs(rem))}`);

        const fill = document.getElementById("budgetLimitProgressFill");
        if (fill) { fill.style.width = `${Math.min(100, b.pct)}%`; fill.className = `bw-progress-fill is-${b.tone}`; }
        const badge = document.getElementById("budgetLimitStatusBadge");
        if (badge) { badge.textContent = b.label; badge.className = `bw-status-badge is-${b.tone}`; }

        const advice = generateDailyAdvice();
        setTxt("dailyAdviceTag", advice.tag);
        setTxt("dailyAdviceText", advice.text);

        // Optional Smart Savings Plan card on Home
        const spCard = document.getElementById("homeSavingsPlanCard");
        if (spCard) {
            spCard.hidden = !app.state.savingsPlan.showOnDashboard;
            if (!spCard.hidden) {
                const totalSaved = (app.state.savingsGoals || []).filter((g) => !g.archived).reduce((sum, g) => sum + g.currentAmount, 0);
                setTxt("homePlannedSavingsVal", formatMoney(weekly.plannedSavings));
                setTxt("homeSpendableBudgetVal", formatMoney(weekly.spendableBudget));
                setTxt("homeTotalSavedVal", formatMoney(totalSaved));
            }
        }

        const net = monthly.monthlyIncome - monthly.monthlyExpenses;
        const rate = monthly.monthlyIncome > 0 ? ((net / monthly.monthlyIncome) * 100).toFixed(1) : "0";
        const netEl = document.getElementById("netCashFlowAmount");
        if (netEl) {
            netEl.textContent = formatMoney(net, true);
            netEl.className = `bw-netflow-amount ${net >= 0 ? "is-positive" : "is-negative"}`;
        }
        const netBadge = document.getElementById("netCashFlowBadge");
        if (netBadge) {
            netBadge.textContent = net >= 0 ? "Healthy Surplus" : "Monthly Deficit";
            netBadge.className = `bw-status-badge ${net >= 0 ? "is-success" : "is-danger"}`;
        }
        setTxt("netCashFlowInflow", formatMoney(monthly.monthlyIncome));
        setTxt("netCashFlowOutflow", formatMoney(monthly.monthlyExpenses));
        setTxt("netCashFlowSavingsRate", `${rate}%`);

        const recent = [...app.state.transactions].sort((a, b2) => b2.date.localeCompare(a.date)).slice(0, 5);
        const tbody = document.getElementById("recentTransactionsTbody");
        const wrap = document.getElementById("recentTransactionsTableWrap");
        const empty = document.getElementById("recentTransactionsEmpty");
        if (tbody && wrap && empty) {
            if (recent.length === 0) {
                wrap.hidden = true;
                empty.hidden = false;
            } else {
                wrap.hidden = false;
                empty.hidden = true;
                tbody.innerHTML = recent.map((tx) => {
                    const isInc = tx.type === "income";
                    return `
                        <tr>
                            <td><div class="bw-tx-title">${escapeHtml(tx.description)}</div>${tx.notes ? `<div class="bw-tx-note">${escapeHtml(tx.notes)}</div>` : ""}</td>
                            <td><span class="bw-cat-chip">${escapeHtml(tx.category)}</span></td>
                            <td class="bw-muted-sm">${formatDisplayDate(tx.date)}</td>
                            <td><span class="bw-type-badge ${isInc ? "is-income" : "is-expense"}">${isInc ? "Income" : "Expense"}</span></td>
                            <td class="bw-text-right bw-tx-amount ${isInc ? "is-positive" : "is-negative"}">${formatMoney(isInc ? tx.amount : -tx.amount, true)}</td>
                        </tr>
                    `;
                }).join("");
            }
        }
        renderHomeCharts();
    }

    function renderHomeCharts() {
        if (typeof Chart === "undefined") return;
        const colors = getChartColors();
        const meta = getCurrencyMeta();
        const txs = app.state.transactions;

        const barCanvas = document.getElementById("incomeExpenseBarChart");
        const barEmpty = document.getElementById("incomeExpenseEmpty");
        if (barCanvas && barEmpty) {
            destroyChart("homeBar");
            if (txs.length === 0) { barEmpty.hidden = false; }
            else {
                barEmpty.hidden = true;
                const byMonth = {};
                txs.forEach((t) => {
                    const ym = t.date.slice(0, 7);
                    if (!byMonth[ym]) byMonth[ym] = { income: 0, expenses: 0 };
                    if (t.type === "income") byMonth[ym].income += t.amount;
                    else byMonth[ym].expenses += t.amount;
                });
                const keys = Object.keys(byMonth).sort();
                const labels = keys.map((k) => {
                    const [y, m] = k.split("-").map(Number);
                    return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "short", year: "numeric" });
                });
                app.charts.homeBar = new Chart(barCanvas, {
                    type: "bar",
                    data: {
                        labels,
                        datasets: [
                            { label: "Income", data: keys.map((k) => Number(byMonth[k].income.toFixed(2))), backgroundColor: colors.slate, borderRadius: 6 },
                            { label: "Expenses", data: keys.map((k) => Number(byMonth[k].expenses.toFixed(2))), backgroundColor: colors.dusty, borderRadius: 6 }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: { legend: { position: "top", align: "end", labels: { color: colors.text, font: { family: "DM Sans", weight: "600" } } } },
                        scales: {
                            x: { grid: { display: false }, ticks: { color: colors.muted } },
                            y: { grid: { color: colors.grid }, ticks: { color: colors.muted, callback: (v) => `${meta.symbol}${v}` } }
                        }
                    }
                });
            }
        }

        const donutCanvas = document.getElementById("expenseBreakdownDonutChart");
        const donutEmpty = document.getElementById("expenseDonutEmpty");
        const legendEl = document.getElementById("expenseBreakdownLegend");
        if (donutCanvas && donutEmpty && legendEl) {
            destroyChart("homeDonut");
            const monthly = computeMonthlyMetrics();
            const catTotals = {};
            monthly.expenseTxs.forEach((t) => { catTotals[t.category] = (catTotals[t.category] || 0) + t.amount; });
            const entries = Object.entries(catTotals).sort((a, b2) => b2[1] - a[1]);
            if (entries.length === 0) { donutEmpty.hidden = false; legendEl.innerHTML = ""; }
            else {
                donutEmpty.hidden = true;
                const total = entries.reduce((s, e) => s + e[1], 0);
                app.charts.homeDonut = new Chart(donutCanvas, {
                    type: "doughnut",
                    data: {
                        labels: entries.map((e) => e[0]),
                        datasets: [{ data: entries.map((e) => e[1]), backgroundColor: entries.map((_, i) => CHART_PALETTE[i % CHART_PALETTE.length]), borderColor: colors.cardBg, borderWidth: 2 }]
                    },
                    options: { responsive: true, maintainAspectRatio: false, cutout: "70%", plugins: { legend: { display: false } } }
                });
                legendEl.innerHTML = entries.map(([cat, amt], i) => {
                    const pct = total > 0 ? Math.round((amt / total) * 100) : 0;
                    return `<div class="bw-legend-row"><span class="bw-legend-label"><span class="bw-legend-dot" style="background-color:${CHART_PALETTE[i % CHART_PALETTE.length]};"></span><span>${escapeHtml(cat)}</span></span><span class="bw-legend-val"><strong>${formatMoney(amt)}</strong> <span class="bw-muted-xs">(${pct}%)</span></span></div>`;
                }).join("");
            }
        }

        const lineCanvas = document.getElementById("dailyTrajectoryLineChart");
        const lineEmpty = document.getElementById("dailyTrendEmpty");
        if (lineCanvas && lineEmpty) {
            destroyChart("homeLine");
            const today = new Date();
            const days = Array.from({ length: 7 }, (_, i) => {
                const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + i);
                const iso = toIsoDate(d);
                return { label: d.toLocaleDateString("en-US", { month: "short", day: "2-digit" }), sum: txs.filter((t) => t.type === "expense" && t.date === iso).reduce((s, t) => s + t.amount, 0) };
            });
            if (days.every((d) => d.sum === 0)) { lineEmpty.hidden = false; }
            else {
                lineEmpty.hidden = true;
                app.charts.homeLine = new Chart(lineCanvas, {
                    type: "line",
                    data: {
                        labels: days.map((d) => d.label),
                        datasets: [{ label: "Daily Expenses", data: days.map((d) => d.sum), borderColor: colors.slate, backgroundColor: "rgba(155, 180, 200, 0.25)", fill: true, tension: 0.35, pointRadius: 4, pointBackgroundColor: colors.espresso }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: { legend: { display: false } },
                        scales: {
                            x: { grid: { display: false }, ticks: { color: colors.muted, font: { size: 11 } } },
                            y: { grid: { color: colors.grid }, ticks: { color: colors.muted, callback: (v) => `${meta.symbol}${v}` } }
                        }
                    }
                });
            }
        }
    }

    /* ================= WEEKLY BUDGET PAGE ================= */
    function renderWeeklyBudgetPage() {
        const m = computeWeeklyMetrics(app.weekOffset);
        const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
        const dayWord = isStudentAccount(app.state.student.accountType) ? "school day(s)" : "budget day(s)";

        setTxt("wbWeeklyAllowanceVal", formatMoney(m.weeklyAllowance));
        setTxt("wbWeeklySpentVal", formatMoney(m.weeklySpent));
        setTxt("wbWeekTxCount", `${m.expenseCount} expense(s) this week`);
        setTxt("wbWeeklyRemainingVal", formatMoney(m.weeklyRemaining));
        setTxt("wbRemainingSchoolDaysText", `${m.remainingSchoolDays} ${dayWord} remaining`);
        setTxt("wbDailyAllowanceVal", formatMoney(m.dailyAllowance));
        setTxt("wbDailyStatusNote", m.statusNote);

        setTxt("wbGuidanceTitle", m.headline);
        setTxt("wbGuidanceCopy", m.tip);
        setTxt("wbGuidanceBadge", m.badge);
        setTxt("wbSpentTodayVal", formatMoney(m.spentToday));
        setTxt("wbSelectedDaysCount", `${(app.state.schoolDays || []).length} day(s)`);

        const allowInput = document.getElementById("wbAllowanceInput");
        if (allowInput) allowInput.value = m.weeklyAllowance;
        document.querySelectorAll("#wbSchoolDaysChips input").forEach((cb) => {
            cb.checked = (app.state.schoolDays || []).includes(Number(cb.value));
        });

        const rangeTitle = document.getElementById("wbCalendarRangeTitle");
        if (rangeTitle) {
            const fmt = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
            rangeTitle.textContent = `${fmt(m.start)} – ${fmt(m.end)}, ${m.end.getFullYear()}`;
        }

        const grid = document.getElementById("wbCalendarGrid");
        if (grid) {
            grid.innerHTML = m.days.map((d) => {
                const dayName = d.date.toLocaleDateString("en-US", { weekday: "short" });
                const dayDate = d.date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
                const allocText = d.isSchoolDay && !d.isPast && m.dailyAllowance > 0 ? formatMoney(m.dailyAllowance) : "—";
                return `
                    <div class="bw-day-card ${d.isSchoolDay ? "is-school-day" : ""} ${d.isToday ? "is-today" : ""}">
                        <div class="bw-day-card-top">
                            <div>
                                <div class="bw-day-name">${dayName} ${d.isToday ? '<span class="bw-pill bw-pill-soft">Today</span>' : ""}</div>
                                <div class="bw-day-date">${dayDate}</div>
                            </div>
                        </div>
                        <button type="button" class="bw-day-toggle-btn js-toggle-school-day" data-dow="${d.dow}">
                            ${d.isSchoolDay ? (isStudentAccount(app.state.student.accountType) ? "School Day" : "Active Day") : "Off Day"}
                        </button>
                        <div class="bw-day-metrics">
                            <div><span class="bw-muted-xs">Target:</span> <strong>${allocText}</strong></div>
                            <div><span class="bw-muted-xs">Spent:</span> <strong>${formatMoney(d.daySpent)}</strong></div>
                        </div>
                    </div>
                `;
            }).join("");
        }

        const bdEl = document.getElementById("wbBreakdownList");
        if (bdEl) {
            const startIso = toIsoDate(m.start);
            const endIso = toIsoDate(m.end);
            const weekExpenses = app.state.transactions.filter((t) => t.type === "expense" && t.date >= startIso && t.date <= endIso);
            const cats = {};
            weekExpenses.forEach((t) => { cats[t.category] = (cats[t.category] || 0) + t.amount; });
            const entries = Object.entries(cats).sort((a, b2) => b2[1] - a[1]);
            bdEl.innerHTML = entries.length === 0
                ? `<div class="bw-empty-state">No expenses recorded for this week yet.</div>`
                : entries.map(([cat, amt]) => `<div class="bw-breakdown-row"><strong>${escapeHtml(cat)}</strong><span class="is-negative"><strong>${formatMoney(amt)}</strong></span></div>`).join("");
        }
    }

    function initWeeklyBudgetEvents() {
        document.getElementById("wbAllowanceForm")?.addEventListener("submit", (e) => {
            e.preventDefault();
            const val = parseFloat(document.getElementById("wbAllowanceInput")?.value || "0");
            if (Number.isNaN(val) || val < 0) { showToast("Enter a valid non-negative budget.", "danger"); return; }
            app.state.weeklyAllowance = val;
            saveState();
            evaluateNotifications();
            renderWeeklyBudgetPage();
            showToast("Weekly budget updated.", "success");
        });

        document.querySelectorAll("#wbSchoolDaysChips input").forEach((cb) => {
            cb.addEventListener("change", () => {
                app.state.schoolDays = Array.from(document.querySelectorAll("#wbSchoolDaysChips input:checked")).map((i) => Number(i.value));
                saveState();
                renderWeeklyBudgetPage();
            });
        });

        document.getElementById("wbCalendarGrid")?.addEventListener("click", (e) => {
            const btn = e.target.closest(".js-toggle-school-day");
            if (!btn) return;
            const dow = Number(btn.getAttribute("data-dow"));
            const set = new Set(app.state.schoolDays || []);
            if (set.has(dow)) set.delete(dow); else set.add(dow);
            app.state.schoolDays = Array.from(set);
            saveState();
            renderWeeklyBudgetPage();
        });

        document.getElementById("wbPrevWeekBtn")?.addEventListener("click", () => { app.weekOffset -= 1; renderWeeklyBudgetPage(); });
        document.getElementById("wbNextWeekBtn")?.addEventListener("click", () => { app.weekOffset += 1; renderWeeklyBudgetPage(); });
        document.getElementById("wbThisWeekBtn")?.addEventListener("click", () => { app.weekOffset = 0; renderWeeklyBudgetPage(); });
    }

    /* ================= TRANSACTIONS PAGE ================= */
    function populateTransactionCategoryFilter() {
        const sel = document.getElementById("txCategoryFilter");
        if (!sel) return;
        const allCats = [...new Set([...app.state.categories.expense.map((c) => c.name), ...app.state.categories.income.map((c) => c.name)])];
        const current = sel.value || "all";
        sel.innerHTML = `<option value="all">All Categories</option>` + allCats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
        if (allCats.includes(current)) sel.value = current;
    }

    function renderTransactionsPage() {
        populateTransactionCategoryFilter();
        const search = (document.getElementById("txSearchInput")?.value || "").trim().toLowerCase();
        const type = document.getElementById("txTypeFilter")?.value || "all";
        const cat = document.getElementById("txCategoryFilter")?.value || "all";
        const from = document.getElementById("txDateFromFilter")?.value || "";
        const to = document.getElementById("txDateToFilter")?.value || "";
        const sort = document.getElementById("txSortSelect")?.value || "date-desc";

        const list = [...app.state.transactions].filter((t) => {
            if (type !== "all" && t.type !== type) return false;
            if (cat !== "all" && t.category !== cat) return false;
            if (from && t.date < from) return false;
            if (to && t.date > to) return false;
            if (search && !t.description.toLowerCase().includes(search) && !(t.notes || "").toLowerCase().includes(search)) return false;
            return true;
        }).sort((a, b2) => {
            if (sort === "date-asc") return a.date.localeCompare(b2.date);
            if (sort === "amount-desc") return b2.amount - a.amount;
            if (sort === "amount-asc") return a.amount - b2.amount;
            return b2.date.localeCompare(a.date);
        });

        const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
        setTxt("txSummaryIncome", formatMoney(list.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0)));
        setTxt("txSummaryExpenses", formatMoney(list.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0)));
        setTxt("txSummaryCount", String(list.length));

        const tbody = document.getElementById("txLedgerTbody");
        const wrap = document.getElementById("txLedgerTableWrap");
        const empty = document.getElementById("txLedgerEmpty");
        if (!tbody || !wrap || !empty) return;

        if (list.length === 0) {
            wrap.hidden = true;
            empty.hidden = false;
            return;
        }
        wrap.hidden = false;
        empty.hidden = true;
        tbody.innerHTML = list.map((tx) => {
            const isInc = tx.type === "income";
            return `
                <tr>
                    <td><div class="bw-tx-title">${escapeHtml(tx.description)}</div>${tx.notes ? `<div class="bw-tx-note">${escapeHtml(tx.notes)}</div>` : ""}</td>
                    <td><span class="bw-cat-chip">${escapeHtml(tx.category)}</span></td>
                    <td class="bw-muted-sm">${formatDisplayDate(tx.date)}</td>
                    <td><span class="bw-type-badge ${isInc ? "is-income" : "is-expense"}">${isInc ? "Income" : "Expense"}</span></td>
                    <td class="bw-text-right bw-tx-amount ${isInc ? "is-positive" : "is-negative"}">${formatMoney(isInc ? tx.amount : -tx.amount, true)}</td>
                    <td class="bw-text-right">
                        <div class="bw-row-menu-wrap">
                            <button type="button" class="bw-icon-btn js-row-menu-btn" aria-label="Transaction actions" aria-expanded="false">&#8942;</button>
                            <div class="bw-row-menu" hidden>
                                <button type="button" class="bw-dropdown-item js-tx-edit" data-id="${escapeHtml(tx.id)}">Edit</button>
                                <button type="button" class="bw-dropdown-item is-danger js-tx-delete" data-id="${escapeHtml(tx.id)}">Delete</button>
                            </div>
                        </div>
                    </td>
                </tr>
            `;
        }).join("");
    }

    function initTransactionsEvents() {
        ["txSearchInput", "txTypeFilter", "txCategoryFilter", "txDateFromFilter", "txDateToFilter", "txSortSelect"].forEach((id) => {
            document.getElementById(id)?.addEventListener("input", renderTransactionsPage);
            document.getElementById(id)?.addEventListener("change", renderTransactionsPage);
        });
        document.getElementById("txResetFiltersBtn")?.addEventListener("click", () => {
            document.getElementById("txSearchInput").value = "";
            document.getElementById("txTypeFilter").value = "all";
            document.getElementById("txCategoryFilter").value = "all";
            document.getElementById("txDateFromFilter").value = "";
            document.getElementById("txDateToFilter").value = "";
            document.getElementById("txSortSelect").value = "date-desc";
            renderTransactionsPage();
        });
        document.getElementById("txLedgerTbody")?.addEventListener("click", (e) => {
            const menuBtn = e.target.closest(".js-row-menu-btn");
            if (menuBtn) {
                e.stopPropagation();
                const menu = menuBtn.nextElementSibling;
                const isHidden = menu.hidden;
                document.querySelectorAll(".bw-row-menu").forEach((m) => { m.hidden = true; });
                menu.hidden = !isHidden;
                return;
            }
            const editBtn = e.target.closest(".js-tx-edit");
            if (editBtn) {
                const tx = app.state.transactions.find((t) => t.id === editBtn.getAttribute("data-id"));
                if (tx) openTransactionModalForEdit(tx);
                return;
            }
            const delBtn = e.target.closest(".js-tx-delete");
            if (delBtn) {
                const id = delBtn.getAttribute("data-id");
                const tx = app.state.transactions.find((t) => t.id === id);
                if (!tx) return;
                openConfirmModal("Delete Transaction", `Remove "${tx.description}" (${formatMoney(tx.amount, false, false)}) from your ledger?`, () => {
                    app.state.transactions = app.state.transactions.filter((t) => t.id !== id);
                    saveState();
                    evaluateNotifications();
                    renderTransactionsPage();
                    showToast("Transaction deleted.", "info");
                });
            }
        });
        document.addEventListener("click", () => { document.querySelectorAll(".bw-row-menu").forEach((m) => { m.hidden = true; }); });
    }

    /* ================= BUDGETS & SMART SAVINGS PLAN PAGE ================= */
    function renderBudgetsGoalsPage() {
        const monthly = computeMonthlyMetrics();
        const weekly = computeWeeklyMetrics(0);
        const b = monthly.budgetStatus;
        const sp = app.state.savingsPlan;
        const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };

        setTxt("bgOverallSpent", formatMoney(monthly.monthlyExpenses));
        const rem = app.state.monthlyLimit - monthly.monthlyExpenses;
        setTxt("bgOverallRemaining", rem >= 0 ? formatMoney(rem) : `-${formatMoney(Math.abs(rem))}`);
        setTxt("bgOverallPercentText", `${b.pct}% used`);
        setTxt("bgOverallLimitDisplay", `Limit: ${formatMoney(app.state.monthlyLimit)}`);
        const badge = document.getElementById("bgOverallStatusBadge");
        if (badge) { badge.textContent = b.label; badge.className = `bw-status-badge is-${b.tone}`; }
        const fill = document.getElementById("bgOverallProgressFill");
        if (fill) { fill.style.width = `${Math.min(100, b.pct)}%`; fill.className = `bw-progress-fill is-${b.tone}`; }
        const limitInput = document.getElementById("bgMonthlyLimitInput");
        if (limitInput) limitInput.value = app.state.monthlyLimit;

        // Smart Savings Plan card
        const sspStatus = document.getElementById("sspStatusBadge");
        const sspPauseBtn = document.getElementById("sspPauseToggleBtn");
        if (sspStatus && sspPauseBtn) {
            if (!sp.enabled) { sspStatus.textContent = "Disabled"; sspPauseBtn.textContent = "Enable Plan"; }
            else if (sp.paused) { sspStatus.textContent = "Paused"; sspPauseBtn.textContent = "Resume Plan"; }
            else { sspStatus.textContent = "Active"; sspPauseBtn.textContent = "Pause Plan"; }
        }
        const modeSel = document.getElementById("sspModeSelect");
        const valInput = document.getElementById("sspValueInput");
        const valLabel = document.getElementById("sspValueLabel");
        if (modeSel && valInput && valLabel) {
            modeSel.value = sp.mode;
            valInput.value = sp.value;
            valLabel.textContent = sp.mode === "percentage" ? "Savings Percentage (%)" : "Fixed Savings Amount";
        }
        setTxt("sspPeriodBaseVal", formatMoney(weekly.weeklyAllowance));
        setTxt("sspPlannedSavingsVal", formatMoney(weekly.plannedSavings));
        setTxt("sspSpendableVal", formatMoney(weekly.spendableBudget));

        const unusedBanner = document.getElementById("sspUnusedSuggestionBanner");
        const unusedTxt = document.getElementById("sspUnusedSuggestionText");
        if (unusedBanner && unusedTxt) {
            if (sp.suggestUnusedTransfer && weekly.remainingSchoolDays === 0 && weekly.weeklyRemaining > 0) {
                unusedBanner.hidden = false;
                unusedTxt.textContent = `Period surplus available: You have ${formatMoney(weekly.weeklyRemaining, false, false)} unused in this week's budget. Consider recording a contribution to one of your savings goals below.`;
            } else {
                unusedBanner.hidden = true;
            }
        }

        // Category Budgets
        const catGrid = document.getElementById("bgCategoryBudgetsGrid");
        const catEmpty = document.getElementById("bgCategoryBudgetsEmpty");
        const budgets = app.state.categoryBudgets || [];
        if (catGrid && catEmpty) {
            if (budgets.length === 0) { catGrid.innerHTML = ""; catEmpty.hidden = false; }
            else {
                catEmpty.hidden = true;
                catGrid.innerHTML = budgets.map((cb) => {
                    const spent = monthly.expenseTxs.filter((t) => t.category === cb.category).reduce((s, t) => s + t.amount, 0);
                    const st = getBudgetStatus(spent, cb.limit);
                    const catRem = cb.limit - spent;
                    return `
                        <article class="bw-card">
                            <div class="bw-card-head">
                                <div><h3 class="bw-card-title">${escapeHtml(cb.category)}</h3><span class="bw-muted-xs">Monthly Cap: ${formatMoney(cb.limit)}</span></div>
                                <div class="bw-card-actions">
                                    <span class="bw-status-badge is-${st.tone}">${st.label}</span>
                                    <button type="button" class="bw-icon-btn js-edit-budget" data-id="${escapeHtml(cb.id)}" title="Edit">&#9998;</button>
                                    <button type="button" class="bw-icon-btn js-delete-budget" data-id="${escapeHtml(cb.id)}" title="Delete">&times;</button>
                                </div>
                            </div>
                            <div class="bw-progress-track"><div class="bw-progress-fill is-${st.tone}" style="width: ${Math.min(100, st.pct)}%;"></div></div>
                            <div class="bw-progress-meta"><span>${st.pct}% used (${formatMoney(spent)})</span><span>${catRem >= 0 ? `Left: ${formatMoney(catRem)}` : `Over: ${formatMoney(Math.abs(catRem))}`}</span></div>
                        </article>
                    `;
                }).join("");
            }
        }

        // Savings Goals (with milestones, estimated completion, history, archive)
        const showArchived = Boolean(document.getElementById("bgShowArchivedGoalsToggle")?.checked);
        const goalsGrid = document.getElementById("bgSavingsGoalsGrid");
        const goalsEmpty = document.getElementById("bgSavingsGoalsEmpty");
        const goals = (app.state.savingsGoals || []).filter((g) => showArchived || !g.archived);

        if (goalsGrid && goalsEmpty) {
            if (goals.length === 0) { goalsGrid.innerHTML = ""; goalsEmpty.hidden = false; }
            else {
                goalsEmpty.hidden = true;
                goalsGrid.innerHTML = goals.map((g) => {
                    const pct = g.targetAmount > 0 ? Math.round((g.currentAmount / g.targetAmount) * 100) : 0;
                    const remGoal = Math.max(0, g.targetAmount - g.currentAmount);
                    const done = pct >= 100;
                    const estPeriods = (!done && g.plannedContribution > 0) ? Math.ceil(remGoal / g.plannedContribution) : 0;
                    const estText = done ? "Goal reached" : (estPeriods > 0 ? `~${estPeriods} period(s) at ${formatMoney(g.plannedContribution, false, false)}` : "Set planned contribution");
                    const milestones = [25, 50, 75, 100].map((m) => `<span class="bw-milestone-chip ${pct >= m ? "is-reached" : ""}">${m}%</span>`).join("");
                    const hist = (g.history || []).slice(0, 3).map((h) => `<div class="bw-history-item"><span>${escapeHtml(h.date)} (${h.type === "withdraw" ? "Withdrawal" : "Saved"})</span><strong>${h.type === "withdraw" ? "-" : "+"}${formatMoney(h.amount)}</strong></div>`).join("");

                    return `
                        <article class="bw-card">
                            <div class="bw-card-head">
                                <div>
                                    <h3 class="bw-card-title">${escapeHtml(g.name)} ${g.isEmergency ? '<span class="bw-pill bw-pill-soft">Emergency</span>' : ""} ${g.archived ? '<span class="bw-pill bw-pill-soft">Archived</span>' : ""}</h3>
                                    <span class="bw-muted-xs">${g.targetDate ? `Target: ${escapeHtml(g.targetDate)}` : "Flexible target"} • ${estText}</span>
                                </div>
                                <div class="bw-card-actions">
                                    <span class="bw-status-badge ${done ? "is-success" : "is-slate"}">${pct}%</span>
                                    <button type="button" class="bw-icon-btn js-edit-goal" data-id="${escapeHtml(g.id)}" title="Edit goal">&#9998;</button>
                                    <button type="button" class="bw-icon-btn js-archive-goal" data-id="${escapeHtml(g.id)}" title="${g.archived ? "Restore" : "Archive"}">${g.archived ? "&#8634;" : "&#128451;"}</button>
                                    <button type="button" class="bw-icon-btn js-delete-goal" data-id="${escapeHtml(g.id)}" title="Delete goal">&times;</button>
                                </div>
                            </div>
                            <div class="bw-progress-track"><div class="bw-progress-fill ${done ? "is-success" : ""}" style="width: ${Math.min(100, pct)}%;"></div></div>
                            <div class="bw-progress-meta">
                                <span>Saved: <strong>${formatMoney(g.currentAmount)}</strong></span>
                                <span>Remaining: <strong>${formatMoney(remGoal)}</strong> / ${formatMoney(g.targetAmount)}</span>
                            </div>
                            <div class="bw-milestone-row">${milestones}</div>
                            <div class="bw-action-btn-row">
                                <button type="button" class="bw-btn bw-btn-secondary bw-btn-sm js-add-contrib" data-id="${escapeHtml(g.id)}">+ Add Contribution</button>
                                <button type="button" class="bw-btn bw-btn-ghost bw-btn-sm js-withdraw-goal" data-id="${escapeHtml(g.id)}">Withdraw</button>
                            </div>
                            ${hist ? `<div class="bw-history-list">${hist}</div>` : ""}
                        </article>
                    `;
                }).join("");
            }
        }
    }

    function initBudgetsGoalsEvents() {
        document.getElementById("bgMonthlyLimitForm")?.addEventListener("submit", (e) => {
            e.preventDefault();
            const val = parseFloat(document.getElementById("bgMonthlyLimitInput")?.value || "0");
            if (Number.isNaN(val) || val < 0) { showToast("Enter a valid monthly limit.", "danger"); return; }
            app.state.monthlyLimit = val;
            saveState();
            evaluateNotifications();
            renderBudgetsGoalsPage();
            showToast("Monthly spending limit updated.", "success");
        });

        document.getElementById("sspModeSelect")?.addEventListener("change", (e) => {
            document.getElementById("sspValueLabel").textContent = e.target.value === "percentage" ? "Savings Percentage (%)" : "Fixed Savings Amount";
        });

        document.getElementById("sspConfigForm")?.addEventListener("submit", (e) => {
            e.preventDefault();
            const mode = document.getElementById("sspModeSelect").value;
            const val = parseFloat(document.getElementById("sspValueInput").value || "0");
            if (Number.isNaN(val) || val < 0 || (mode === "percentage" && val > 100)) {
                showToast("Enter a valid savings allocation (0–100% or positive amount).", "danger");
                return;
            }
            app.state.savingsPlan.mode = mode;
            app.state.savingsPlan.value = val;
            saveState();
            renderBudgetsGoalsPage();
            showToast("Smart Savings Plan updated.", "success");
        });

        document.getElementById("sspPauseToggleBtn")?.addEventListener("click", () => {
            if (!app.state.savingsPlan.enabled) { app.state.savingsPlan.enabled = true; app.state.savingsPlan.paused = false; }
            else { app.state.savingsPlan.paused = !app.state.savingsPlan.paused; }
            saveState();
            renderBudgetsGoalsPage();
            showToast(app.state.savingsPlan.paused ? "Savings allocation paused." : "Savings allocation active.", "info");
        });

        document.getElementById("bgShowArchivedGoalsToggle")?.addEventListener("change", renderBudgetsGoalsPage);

        const populateBudgetCats = () => {
            const sel = document.getElementById("bgBudgetCategorySelect");
            if (!sel) return;
            sel.innerHTML = app.state.categories.expense.filter((c) => !c.archived).map((c) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join("");
        };

        document.getElementById("openAddBudgetModalBtn")?.addEventListener("click", () => {
            populateBudgetCats();
            document.getElementById("bgBudgetEditId").value = "";
            document.getElementById("bgBudgetAmountInput").value = "";
            document.getElementById("bgBudgetModalTitle").textContent = "Add Category Budget";
            openModal("bgBudgetModalBackdrop");
        });

        document.getElementById("bgBudgetForm")?.addEventListener("submit", (e) => {
            e.preventDefault();
            const editId = document.getElementById("bgBudgetEditId").value;
            const category = document.getElementById("bgBudgetCategorySelect").value;
            const limit = parseFloat(document.getElementById("bgBudgetAmountInput").value || "0");
            const errEl = document.getElementById("bgBudgetAmountError");
            if (Number.isNaN(limit) || limit <= 0) { errEl.textContent = "Enter an amount above 0."; return; }
            errEl.textContent = "";
            if (editId) {
                const item = app.state.categoryBudgets.find((b) => b.id === editId);
                if (item) { item.category = category; item.limit = limit; }
            } else {
                const existing = app.state.categoryBudgets.find((b) => b.category === category);
                if (existing) existing.limit = limit;
                else app.state.categoryBudgets.push({ id: `cb-${Date.now()}`, category, limit });
            }
            saveState();
            closeModal("bgBudgetModalBackdrop");
            renderBudgetsGoalsPage();
            showToast("Category budget saved.", "success");
        });

        document.getElementById("bgCategoryBudgetsGrid")?.addEventListener("click", (e) => {
            const editBtn = e.target.closest(".js-edit-budget");
            if (editBtn) {
                const item = app.state.categoryBudgets.find((b) => b.id === editBtn.getAttribute("data-id"));
                if (!item) return;
                populateBudgetCats();
                document.getElementById("bgBudgetEditId").value = item.id;
                document.getElementById("bgBudgetCategorySelect").value = item.category;
                document.getElementById("bgBudgetAmountInput").value = item.limit;
                document.getElementById("bgBudgetModalTitle").textContent = "Edit Category Budget";
                openModal("bgBudgetModalBackdrop");
                return;
            }
            const delBtn = e.target.closest(".js-delete-budget");
            if (delBtn) {
                const id = delBtn.getAttribute("data-id");
                openConfirmModal("Remove Category Budget", "Remove this category spending cap?", () => {
                    app.state.categoryBudgets = app.state.categoryBudgets.filter((b) => b.id !== id);
                    saveState();
                    renderBudgetsGoalsPage();
                });
            }
        });

        document.getElementById("openAddGoalModalBtn")?.addEventListener("click", () => {
            document.getElementById("bgGoalEditId").value = "";
            document.getElementById("bgGoalForm").reset();
            document.getElementById("bgGoalCurrentInput").value = "0";
            document.getElementById("bgGoalPlannedInput").value = "250";
            document.getElementById("bgGoalModalTitle").textContent = "Add Savings Goal";
            openModal("bgGoalModalBackdrop");
        });

        document.getElementById("bgGoalForm")?.addEventListener("submit", (e) => {
            e.preventDefault();
            const editId = document.getElementById("bgGoalEditId").value;
            const name = document.getElementById("bgGoalNameInput").value.trim();
            const targetAmount = parseFloat(document.getElementById("bgGoalTargetInput").value || "0");
            const currentAmount = parseFloat(document.getElementById("bgGoalCurrentInput").value || "0");
            const plannedContribution = parseFloat(document.getElementById("bgGoalPlannedInput").value || "0");
            const targetDate = document.getElementById("bgGoalDateInput").value;
            const isEmergency = Boolean(document.getElementById("bgGoalIsEmergency").checked);

            document.getElementById("bgGoalNameError").textContent = name ? "" : "Goal name is required.";
            document.getElementById("bgGoalTargetError").textContent = targetAmount > 0 ? "" : "Enter a target above 0.";
            if (!name || Number.isNaN(targetAmount) || targetAmount <= 0) return;

            if (editId) {
                const g = app.state.savingsGoals.find((x) => x.id === editId);
                if (g) { g.name = name; g.targetAmount = targetAmount; g.currentAmount = Math.max(0, currentAmount); g.plannedContribution = Math.max(0, plannedContribution); g.targetDate = targetDate; g.isEmergency = isEmergency; }
            } else {
                app.state.savingsGoals.push({
                    id: `sg-${Date.now()}`, name, targetAmount,
                    currentAmount: Math.max(0, currentAmount),
                    plannedContribution: Math.max(0, plannedContribution),
                    targetDate, isEmergency, archived: false, history: []
                });
            }
            saveState();
            evaluateNotifications();
            closeModal("bgGoalModalBackdrop");
            renderBudgetsGoalsPage();
            showToast("Savings goal saved.", "success");
        });

        document.getElementById("bgSavingsGoalsGrid")?.addEventListener("click", (e) => {
            const contribBtn = e.target.closest(".js-add-contrib");
            const withdrawBtn = e.target.closest(".js-withdraw-goal");
            if (contribBtn || withdrawBtn) {
                const isWithdraw = Boolean(withdrawBtn);
                const id = (contribBtn || withdrawBtn).getAttribute("data-id");
                const g = app.state.savingsGoals.find((x) => x.id === id);
                if (!g) return;
                document.getElementById("bgContribGoalId").value = g.id;
                document.getElementById("bgContribMode").value = isWithdraw ? "withdraw" : "deposit";
                document.getElementById("bgContribModalTitle").textContent = isWithdraw ? "Withdraw from Savings" : "Record Savings Contribution";
                document.getElementById("bgContribGoalLabel").textContent = g.name;
                document.getElementById("bgContribAmountInput").value = "";
                document.getElementById("bgContribNoteInput").value = "";
                document.getElementById("bgContribAmountError").textContent = "";
                openModal("bgContribModalBackdrop");
                return;
            }
            const editBtn = e.target.closest(".js-edit-goal");
            if (editBtn) {
                const g = app.state.savingsGoals.find((x) => x.id === editBtn.getAttribute("data-id"));
                if (!g) return;
                document.getElementById("bgGoalEditId").value = g.id;
                document.getElementById("bgGoalNameInput").value = g.name;
                document.getElementById("bgGoalTargetInput").value = g.targetAmount;
                document.getElementById("bgGoalCurrentInput").value = g.currentAmount;
                document.getElementById("bgGoalPlannedInput").value = g.plannedContribution || 0;
                document.getElementById("bgGoalDateInput").value = g.targetDate || "";
                document.getElementById("bgGoalIsEmergency").checked = Boolean(g.isEmergency);
                document.getElementById("bgGoalModalTitle").textContent = "Edit Savings Goal";
                openModal("bgGoalModalBackdrop");
                return;
            }
            const archBtn = e.target.closest(".js-archive-goal");
            if (archBtn) {
                const g = app.state.savingsGoals.find((x) => x.id === archBtn.getAttribute("data-id"));
                if (g) { g.archived = !g.archived; saveState(); renderBudgetsGoalsPage(); showToast(g.archived ? "Goal archived." : "Goal restored.", "info"); }
                return;
            }
            const delBtn = e.target.closest(".js-delete-goal");
            if (delBtn) {
                const id = delBtn.getAttribute("data-id");
                openConfirmModal("Delete Savings Goal", "Permanently delete this savings goal and its contribution history?", () => {
                    app.state.savingsGoals = app.state.savingsGoals.filter((x) => x.id !== id);
                    saveState();
                    evaluateNotifications();
                    renderBudgetsGoalsPage();
                });
            }
        });

        document.getElementById("bgContribForm")?.addEventListener("submit", (e) => {
            e.preventDefault();
            const id = document.getElementById("bgContribGoalId").value;
            const mode = document.getElementById("bgContribMode").value;
            const amt = parseFloat(document.getElementById("bgContribAmountInput").value || "0");
            const note = document.getElementById("bgContribNoteInput").value.trim();
            const errEl = document.getElementById("bgContribAmountError");
            const g = app.state.savingsGoals.find((x) => x.id === id);
            if (!g || Number.isNaN(amt) || amt <= 0) { errEl.textContent = "Enter a valid positive amount."; return; }
            if (mode === "withdraw" && amt > g.currentAmount) { errEl.textContent = "Withdrawal cannot exceed current saved balance."; return; }
            errEl.textContent = "";

            closeModal("bgContribModalBackdrop");
            openConfirmModal(
                mode === "withdraw" ? "Confirm Savings Withdrawal" : "Confirm Savings Contribution",
                `${mode === "withdraw" ? "Withdraw" : "Record"} ${formatMoney(amt, false, false)} ${mode === "withdraw" ? "from" : "to"} "${g.name}"?`,
                () => {
                    if (mode === "withdraw") g.currentAmount -= amt;
                    else g.currentAmount += amt;
                    g.history = g.history || [];
                    g.history.unshift({ date: toIsoDate(new Date()), type: mode, amount: amt, note });
                    saveState();
                    evaluateNotifications();
                    renderBudgetsGoalsPage();
                    showToast(mode === "withdraw" ? "Savings withdrawal recorded." : "Savings contribution recorded!", "success");
                }
            );
        });
    }

    /* ================= ANALYTICS PAGE ================= */
    function getAnalyticsFilteredTransactions() {
        const range = document.getElementById("analyticsRangeSelect")?.value || "this-month";
        const today = new Date();
        const todayIso = toIsoDate(today);
        let fromIso = "";
        let toIso = todayIso;
        let daySpan = 30;

        if (range === "this-month") { fromIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`; daySpan = Math.max(1, today.getDate()); }
        else if (range === "last-30") { const d = new Date(today); d.setDate(today.getDate() - 29); fromIso = toIsoDate(d); daySpan = 30; }
        else if (range === "last-7") { const d = new Date(today); d.setDate(today.getDate() - 6); fromIso = toIsoDate(d); daySpan = 7; }
        else if (range === "custom") {
            fromIso = document.getElementById("analyticsFromDate")?.value || "";
            toIso = document.getElementById("analyticsToDate")?.value || todayIso;
            if (fromIso && toIso && toIso >= fromIso) daySpan = Math.max(1, Math.round((parseLocalDate(toIso) - parseLocalDate(fromIso)) / 86400000) + 1);
        } else { daySpan = 0; }

        const txs = app.state.transactions.filter((t) => {
            if (fromIso && t.date < fromIso) return false;
            if (range !== "all-time" && toIso && t.date > toIso) return false;
            return true;
        });
        if (daySpan === 0 && txs.length > 0) {
            const dates = txs.map((t) => t.date).sort();
            daySpan = Math.max(1, Math.round((parseLocalDate(dates[dates.length - 1]) - parseLocalDate(dates[0])) / 86400000) + 1);
        }
        return { txs, daySpan: Math.max(1, daySpan) };
    }

    function renderAnalyticsPage() {
        const { txs, daySpan } = getAnalyticsFilteredTransactions();
        const inc = txs.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0);
        const expList = txs.filter((t) => t.type === "expense");
        const exp = expList.reduce((s, t) => s + t.amount, 0);
        const net = inc - exp;
        const savingsRate = inc > 0 ? ((net / inc) * 100).toFixed(1) : "0";
        const catTotals = {};
        expList.forEach((t) => { catTotals[t.category] = (catTotals[t.category] || 0) + t.amount; });
        const sortedCats = Object.entries(catTotals).sort((a, b2) => b2[1] - a[1]);
        const topCat = sortedCats[0];

        const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
        const netEl = document.getElementById("anNetCashFlow");
        if (netEl) { netEl.textContent = formatMoney(net, true); netEl.className = `bw-kpi-value ${net >= 0 ? "is-positive" : "is-negative"}`; }
        setTxt("anInOutSummary", `In: ${formatMoney(inc)} • Out: ${formatMoney(exp)}`);
        setTxt("anSavingsRate", `${savingsRate}%`);
        setTxt("anTopCategory", topCat ? topCat[0] : "—");
        setTxt("anTopCategoryAmount", topCat ? `${formatMoney(topCat[1])} total` : "No expenses in range");
        setTxt("anDailyAverage", formatMoney(exp / daySpan));

        if (typeof Chart === "undefined") return;
        const colors = getChartColors();
        const meta = getCurrencyMeta();

        destroyChart("anBar");
        const barEmpty = document.getElementById("anIncomeExpenseEmpty");
        const barCanvas = document.getElementById("anIncomeExpenseChart");
        if (barCanvas && barEmpty) {
            if (txs.length === 0) barEmpty.hidden = false;
            else {
                barEmpty.hidden = true;
                const byMonth = {};
                txs.forEach((t) => { const ym = t.date.slice(0, 7); if (!byMonth[ym]) byMonth[ym] = { inc: 0, exp: 0 }; if (t.type === "income") byMonth[ym].inc += t.amount; else byMonth[ym].exp += t.amount; });
                const keys = Object.keys(byMonth).sort();
                app.charts.anBar = new Chart(barCanvas, {
                    type: "bar",
                    data: { labels: keys, datasets: [{ label: "Income", data: keys.map((k) => byMonth[k].inc), backgroundColor: colors.slate, borderRadius: 6 }, { label: "Expenses", data: keys.map((k) => byMonth[k].exp), backgroundColor: colors.dusty, borderRadius: 6 }] },
                    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { color: colors.text } } }, scales: { x: { grid: { display: false }, ticks: { color: colors.muted } }, y: { grid: { color: colors.grid }, ticks: { color: colors.muted, callback: (v) => `${meta.symbol}${v}` } } } }
                });
            }
        }

        destroyChart("anDonut");
        const catEmpty = document.getElementById("anCategoryEmpty");
        const catCanvas = document.getElementById("anCategoryChart");
        const catLegend = document.getElementById("anCategoryLegend");
        if (catCanvas && catEmpty && catLegend) {
            if (sortedCats.length === 0) { catEmpty.hidden = false; catLegend.innerHTML = ""; }
            else {
                catEmpty.hidden = true;
                app.charts.anDonut = new Chart(catCanvas, {
                    type: "doughnut",
                    data: { labels: sortedCats.map((e) => e[0]), datasets: [{ data: sortedCats.map((e) => e[1]), backgroundColor: sortedCats.map((_, i) => CHART_PALETTE[i % CHART_PALETTE.length]), borderColor: colors.cardBg, borderWidth: 2 }] },
                    options: { responsive: true, maintainAspectRatio: false, cutout: "68%", plugins: { legend: { display: false } } }
                });
                catLegend.innerHTML = sortedCats.map(([c, amt], i) => `<div class="bw-legend-row"><span class="bw-legend-label"><span class="bw-legend-dot" style="background-color:${CHART_PALETTE[i % CHART_PALETTE.length]};"></span><span>${escapeHtml(c)}</span></span><strong>${formatMoney(amt)}</strong></div>`).join("");
            }
        }

        destroyChart("anWeekly");
        const wkEmpty = document.getElementById("anWeeklyTrendEmpty");
        const wkCanvas = document.getElementById("anWeeklyTrendChart");
        if (wkCanvas && wkEmpty) {
            if (expList.length === 0) wkEmpty.hidden = false;
            else {
                wkEmpty.hidden = true;
                const byWeek = {};
                expList.forEach((t) => { const d = parseLocalDate(t.date); const mon = new Date(d); mon.setDate(d.getDate() - (d.getDay() === 0 ? 6 : d.getDay() - 1)); const k = toIsoDate(mon); byWeek[k] = (byWeek[k] || 0) + t.amount; });
                const keys = Object.keys(byWeek).sort();
                app.charts.anWeekly = new Chart(wkCanvas, {
                    type: "line",
                    data: { labels: keys.map((k) => `Wk ${k.slice(5)}`), datasets: [{ label: "Weekly Expenses", data: keys.map((k) => byWeek[k]), borderColor: colors.slate, backgroundColor: "rgba(155, 180, 200, 0.25)", fill: true, tension: 0.3 }] },
                    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { grid: { display: false }, ticks: { color: colors.muted } }, y: { grid: { color: colors.grid }, ticks: { color: colors.muted, callback: (v) => `${meta.symbol}${v}` } } } }
                });
            }
        }

        destroyChart("anMonthly");
        const moEmpty = document.getElementById("anMonthlyTrendEmpty");
        const moCanvas = document.getElementById("anMonthlyTrendChart");
        if (moCanvas && moEmpty) {
            if (expList.length === 0) moEmpty.hidden = false;
            else {
                moEmpty.hidden = true;
                const byMo = {};
                expList.forEach((t) => { const k = t.date.slice(0, 7); byMo[k] = (byMo[k] || 0) + t.amount; });
                const keys = Object.keys(byMo).sort();
                app.charts.anMonthly = new Chart(moCanvas, {
                    type: "bar",
                    data: { labels: keys, datasets: [{ label: "Monthly Expenses", data: keys.map((k) => byMo[k]), backgroundColor: colors.espresso, borderRadius: 6 }] },
                    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { grid: { display: false }, ticks: { color: colors.muted } }, y: { grid: { color: colors.grid }, ticks: { color: colors.muted, callback: (v) => `${meta.symbol}${v}` } } } }
                });
            }
        }
    }

    function initAnalyticsEvents() {
        const rangeSel = document.getElementById("analyticsRangeSelect");
        const customBox = document.getElementById("analyticsCustomDates");
        rangeSel?.addEventListener("change", () => { if (customBox) customBox.hidden = rangeSel.value !== "custom"; renderAnalyticsPage(); });
        document.getElementById("analyticsFromDate")?.addEventListener("change", renderAnalyticsPage);
        document.getElementById("analyticsToDate")?.addEventListener("change", renderAnalyticsPage);
    }

    /* ================= SETTINGS PAGE (SECTIONS A–J) ================= */
    function updateSettingsConditionalFields(accountType) {
        const isStu = isStudentAccount(accountType);
        const stuBox = document.getElementById("setSchoolFields");
        const workBox = document.getElementById("setWorkFields");
        const daysLabel = document.getElementById("setApplicableDaysLabel");
        if (stuBox) stuBox.hidden = !isStu;
        if (workBox) workBox.hidden = (accountType === "Student");
        if (daysLabel) daysLabel.textContent = isStu ? "School days" : "Working / active budget days";
    }

    function updatePushPermissionStatus() {
        const pill = document.getElementById("pushPermissionStatusPill");
        if (!pill) return;
        if (!("Notification" in window)) { pill.textContent = "Not Supported"; return; }
        pill.textContent = Notification.permission === "granted" ? "Allowed" : (Notification.permission === "denied" ? "Blocked" : "Default");
    }

    function renderSettingsPage() {
        const s = app.state.student;
        const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ""; };
        const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = Boolean(v); };

        setVal("setFullName", s.fullName);
        setVal("setPreferredName", s.preferredName);
        setVal("setEmail", s.email);
        setVal("setMobileNumber", s.mobileNumber);
        setVal("setAccountType", s.accountType || "Student");
        setVal("setSchool", s.school);
        setVal("setCourse", s.course);
        setVal("setYearLevel", s.yearLevel || "");
        setVal("setOccupation", s.occupation);
        setVal("setIncomeSource", s.incomeSource);
        updateSettingsConditionalFields(s.accountType || "Student");

        const metaEl = document.getElementById("setProfileMetaDisplay");
        if (metaEl) {
            metaEl.textContent = isStudentAccount(s.accountType)
                ? [s.accountType, s.school, s.course, s.yearLevel].filter(Boolean).join(" • ")
                : [s.accountType, s.occupation, s.incomeSource].filter(Boolean).join(" • ");
        }

        // B. Budget Preferences
        setVal("setBudgetPeriod", app.state.budgetConfig.period);
        setVal("setIncomeFrequency", s.incomeFrequency || "weekly");
        setVal("setWeeklyAllowance", app.state.weeklyAllowance);
        setVal("setMonthlyLimit", app.state.monthlyLimit);
        setVal("setWeekStartDay", app.state.budgetConfig.weekStartDay);
        setVal("setCustomPeriodDays", app.state.budgetConfig.customDays);
        const customGrp = document.getElementById("setCustomPeriodDaysGroup");
        if (customGrp) customGrp.hidden = app.state.budgetConfig.period !== "custom";
        document.querySelectorAll("#setSchoolDaysChips input").forEach((cb) => {
            cb.checked = (app.state.schoolDays || []).includes(Number(cb.value));
        });
        setChk("setAutoRenewBudget", app.state.budgetConfig.autoRenew);
        setChk("setCarryUnusedBudget", app.state.budgetConfig.carryUnused);

        // C. Savings Preferences
        const sp = app.state.savingsPlan;
        setChk("setSspEnabled", sp.enabled);
        setChk("setSspPaused", sp.paused);
        setChk("setShowSavingsOnHome", sp.showOnDashboard);
        setChk("setUnusedToSavings", sp.suggestUnusedTransfer);
        setVal("setSspMode", sp.mode);
        setVal("setSspValue", sp.value);
        setVal("setEmergencyTarget", sp.emergencyTarget);
        setVal("setSavingsContribFreq", sp.contributionFrequency);

        // E. Notifications
        const np = app.state.notifPrefs;
        setChk("notifChannelInApp", np.inApp);
        setChk("notifPrefDaily", np.daily);
        setChk("notifPrefBudget", np.budget);
        setChk("notifPrefBills", np.bills);
        setChk("notifPrefWeekly", np.weekly);
        setChk("notifPrefGoals", np.goals);
        setChk("notifPrefSummaries", np.summaries);
        setChk("notifHideAmounts", np.hideAmounts);
        setVal("notifPreferredTime", np.preferredTime);
        setVal("notifQuietHours", np.quietHours);
        setChk("smsOptInConsent", np.smsOptIn);
        updatePushPermissionStatus();

        // F & G. Appearance & Privacy
        document.querySelectorAll('input[name="setThemeMode"]').forEach((r) => { r.checked = r.value === (app.state.themePreference || "light"); });
        setVal("setCurrencySelect", app.state.currencyCode);
        setVal("setDateFormat", app.state.preferences.dateFormat);
        setVal("setTimezone", app.state.preferences.timezone);
        setChk("setReducedMotion", app.state.preferences.reducedMotion);
        setChk("setHideBalances", app.state.preferences.hideBalances);

        renderSettingsCategories();
    }

    function renderSettingsCategories() {
        const renderList = (type, elId) => {
            const ul = document.getElementById(elId);
            if (!ul) return;
            ul.innerHTML = app.state.categories[type].map((cat) => `
                <li class="bw-category-item ${cat.archived ? "is-archived" : ""}">
                    <span class="bw-legend-label">
                        <span class="bw-cat-dot" style="background-color:${escapeHtml(cat.color)};"></span>
                        <span>${escapeHtml(cat.name)} ${cat.archived ? '<small class="bw-muted-xs">(Archived)</small>' : ""}</span>
                    </span>
                    <span class="bw-card-actions">
                        <button type="button" class="bw-notif-mini-btn js-cat-edit" data-type="${type}" data-name="${escapeHtml(cat.name)}" title="Rename">&#9998;</button>
                        <button type="button" class="bw-notif-mini-btn js-cat-archive" data-type="${type}" data-name="${escapeHtml(cat.name)}" title="${cat.archived ? "Restore" : "Archive"}">${cat.archived ? "&#8634;" : "&times;"}</button>
                    </span>
                </li>
            `).join("");
        };
        renderList("expense", "setExpenseCategoryList");
        renderList("income", "setIncomeCategoryList");
    }

    function initSettingsEvents() {
        const toggleProfileEdit = (editing) => {
            ["setFullName", "setPreferredName", "setEmail", "setMobileNumber", "setAccountType", "setSchool", "setCourse", "setYearLevel", "setOccupation", "setIncomeSource"].forEach((id) => {
                const el = document.getElementById(id);
                if (el) el.disabled = !editing;
            });
            document.getElementById("setProfileSaveRow").hidden = !editing;
        };

        document.getElementById("setAccountType")?.addEventListener("change", (e) => updateSettingsConditionalFields(e.target.value));
        document.getElementById("setEditProfileBtn")?.addEventListener("click", () => toggleProfileEdit(true));
        document.getElementById("acctEditProfileJumpBtn")?.addEventListener("click", () => {
            toggleProfileEdit(true);
            document.getElementById("settingsProfileCard")?.scrollIntoView({ behavior: "smooth" });
        });
        document.getElementById("setCancelProfileBtn")?.addEventListener("click", () => { renderSettingsPage(); toggleProfileEdit(false); });

        // Avatar upload/remove
        document.getElementById("setAvatarFileInput")?.addEventListener("change", (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                app.state.student.avatarDataUrl = String(reader.result || "");
                saveState();
                syncProfileChrome();
                showToast("Profile photo updated locally.", "success");
            };
            reader.readAsDataURL(file);
        });
        document.getElementById("setRemoveAvatarBtn")?.addEventListener("click", () => {
            app.state.student.avatarDataUrl = "";
            saveState();
            syncProfileChrome();
            showToast("Profile photo removed.", "info");
        });

        document.getElementById("setProfileForm")?.addEventListener("submit", (e) => {
            e.preventDefault();
            const prefName = document.getElementById("setPreferredName").value.trim();
            const email = document.getElementById("setEmail").value.trim();
            document.getElementById("setPreferredNameError").textContent = prefName ? "" : "Preferred name is required.";
            document.getElementById("setEmailError").textContent = email.includes("@") ? "" : "Enter a valid email.";
            if (!prefName || !email.includes("@")) return;

            const s = app.state.student;
            s.fullName = document.getElementById("setFullName").value.trim() || prefName;
            s.preferredName = prefName;
            s.email = email;
            s.mobileNumber = document.getElementById("setMobileNumber").value.trim();
            s.accountType = document.getElementById("setAccountType").value;
            s.school = document.getElementById("setSchool").value.trim();
            s.course = document.getElementById("setCourse").value.trim();
            s.yearLevel = document.getElementById("setYearLevel").value;
            s.occupation = document.getElementById("setOccupation").value.trim();
            s.incomeSource = document.getElementById("setIncomeSource").value.trim();
            saveState();
            syncProfileChrome();
            renderSettingsPage();
            toggleProfileEdit(false);
            showToast("Profile saved.", "success");
        });

        // Budget preferences
        document.getElementById("setBudgetPeriod")?.addEventListener("change", (e) => {
            document.getElementById("setCustomPeriodDaysGroup").hidden = e.target.value !== "custom";
        });

        document.getElementById("setBudgetPrefsForm")?.addEventListener("submit", (e) => {
            e.preventDefault();
            const wk = parseFloat(document.getElementById("setWeeklyAllowance").value || "0");
            const mo = parseFloat(document.getElementById("setMonthlyLimit").value || "0");
            if (Number.isNaN(wk) || wk < 0 || Number.isNaN(mo) || mo < 0) { showToast("Enter valid budget amounts.", "danger"); return; }
            app.state.budgetConfig.period = document.getElementById("setBudgetPeriod").value;
            app.state.budgetConfig.customDays = Math.max(1, parseInt(document.getElementById("setCustomPeriodDays").value || "14", 10));
            app.state.budgetConfig.weekStartDay = parseInt(document.getElementById("setWeekStartDay").value || "1", 10);
            app.state.budgetConfig.autoRenew = document.getElementById("setAutoRenewBudget").checked;
            app.state.budgetConfig.carryUnused = document.getElementById("setCarryUnusedBudget").checked;
            app.state.student.incomeFrequency = document.getElementById("setIncomeFrequency").value;
            app.state.weeklyAllowance = wk;
            app.state.monthlyLimit = mo;
            app.state.schoolDays = Array.from(document.querySelectorAll("#setSchoolDaysChips input:checked")).map((i) => Number(i.value));
            saveState();
            evaluateNotifications();
            showToast("Budget preferences saved.", "success");
        });

        // Savings preferences
        document.getElementById("setSavingsPrefsForm")?.addEventListener("submit", (e) => {
            e.preventDefault();
            const sp = app.state.savingsPlan;
            sp.enabled = document.getElementById("setSspEnabled").checked;
            sp.paused = document.getElementById("setSspPaused").checked;
            sp.showOnDashboard = document.getElementById("setShowSavingsOnHome").checked;
            sp.suggestUnusedTransfer = document.getElementById("setUnusedToSavings").checked;
            sp.mode = document.getElementById("setSspMode").value;
            sp.value = Math.max(0, parseFloat(document.getElementById("setSspValue").value || "0"));
            sp.emergencyTarget = Math.max(0, parseFloat(document.getElementById("setEmergencyTarget").value || "0"));
            sp.contributionFrequency = document.getElementById("setSavingsContribFreq").value;
            saveState();
            showToast("Savings preferences saved.", "success");
        });

        // Categories CRUD + Archive/Restore
        document.getElementById("setAddCategoryForm")?.addEventListener("submit", (e) => {
            e.preventDefault();
            const type = document.getElementById("setNewCategoryType").value;
            const name = document.getElementById("setNewCategoryName").value.trim();
            const color = document.getElementById("setNewCategoryColor").value || "#456882";
            if (!name) return;
            if (app.state.categories[type].some((c) => c.name.toLowerCase() === name.toLowerCase())) { showToast("Category already exists.", "warning"); return; }
            app.state.categories[type].push({ name, color, archived: false });
            document.getElementById("setNewCategoryName").value = "";
            saveState();
            renderSettingsCategories();
            showToast(`Category "${name}" added.`, "success");
        });

        document.getElementById("setRestoreDefaultCatsBtn")?.addEventListener("click", () => {
            app.state.categories = cloneDefaultCategories();
            saveState();
            renderSettingsCategories();
            showToast("Default categories restored.", "info");
        });

        const handleCatAction = (e) => {
            const editBtn = e.target.closest(".js-cat-edit");
            if (editBtn) {
                const type = editBtn.getAttribute("data-type");
                const oldName = editBtn.getAttribute("data-name");
                const next = window.prompt(`Rename "${oldName}" to:`, oldName);
                if (!next || !next.trim() || next.trim() === oldName) return;
                const trimmed = next.trim();
                const catObj = app.state.categories[type].find((c) => c.name === oldName);
                if (catObj) catObj.name = trimmed;
                app.state.transactions.forEach((t) => { if (t.type === type && t.category === oldName) t.category = trimmed; });
                app.state.categoryBudgets.forEach((b) => { if (b.category === oldName) b.category = trimmed; });
                saveState();
                renderSettingsCategories();
                showToast("Category renamed (historical transactions preserved).", "success");
                return;
            }
            const archBtn = e.target.closest(".js-cat-archive");
            if (archBtn) {
                const type = archBtn.getAttribute("data-type");
                const name = archBtn.getAttribute("data-name");
                const catObj = app.state.categories[type].find((c) => c.name === name);
                if (!catObj) return;
                catObj.archived = !catObj.archived;
                saveState();
                renderSettingsCategories();
                showToast(catObj.archived ? `"${name}" archived (historical records preserved).` : `"${name}" restored.`, "info");
            }
        };
        document.getElementById("setExpenseCategoryList")?.addEventListener("click", handleCatAction);
        document.getElementById("setIncomeCategoryList")?.addEventListener("click", handleCatAction);

        // Notifications & Push Permission
        const bindNotif = (id, key) => document.getElementById(id)?.addEventListener("change", (e) => { app.state.notifPrefs[key] = e.target.checked; saveState(); evaluateNotifications(); });
        bindNotif("notifChannelInApp", "inApp");
        bindNotif("notifPrefDaily", "daily");
        bindNotif("notifPrefBudget", "budget");
        bindNotif("notifPrefBills", "bills");
        bindNotif("notifPrefWeekly", "weekly");
        bindNotif("notifPrefGoals", "goals");
        bindNotif("notifPrefSummaries", "summaries");
        bindNotif("notifHideAmounts", "hideAmounts");
        bindNotif("smsOptInConsent", "smsOptIn");
        document.getElementById("notifPreferredTime")?.addEventListener("change", (e) => { app.state.notifPrefs.preferredTime = e.target.value; saveState(); });
        document.getElementById("notifQuietHours")?.addEventListener("change", (e) => { app.state.notifPrefs.quietHours = e.target.value; saveState(); });

        document.getElementById("requestPushPermBtn")?.addEventListener("click", async () => {
            if (!("Notification" in window)) { showToast("Browser notifications are not supported here.", "warning"); return; }
            const perm = await Notification.requestPermission();
            updatePushPermissionStatus();
            showToast(perm === "granted" ? "Browser notification permission granted." : "Browser notification permission not granted.", "info");
        });

        // Appearance & Privacy
        document.querySelectorAll('input[name="setThemeMode"]').forEach((r) => r.addEventListener("change", (e) => applyTheme(e.target.value)));
        document.getElementById("setCurrencySelect")?.addEventListener("change", (e) => {
            app.state.currencyCode = e.target.value;
            localStorage.setItem("baonwise_currency", e.target.value);
            saveState();
            syncProfileChrome();
            showToast(`Display currency set to ${e.target.value}.`, "info");
        });
        document.getElementById("setDateFormat")?.addEventListener("change", (e) => { app.state.preferences.dateFormat = e.target.value; saveState(); showToast("Date format updated.", "info"); });
        document.getElementById("setTimezone")?.addEventListener("change", (e) => { app.state.preferences.timezone = e.target.value; saveState(); });
        document.getElementById("setReducedMotion")?.addEventListener("change", (e) => { app.state.preferences.reducedMotion = e.target.checked; saveState(); applyTheme(app.state.themePreference); });
        document.getElementById("setHideBalances")?.addEventListener("change", (e) => { app.state.preferences.hideBalances = e.target.checked; saveState(); showToast(e.target.checked ? "Financial balances hidden." : "Financial balances visible.", "info"); });

        document.getElementById("acctDeleteJumpBtn")?.addEventListener("click", handleDeleteAccount);
        document.getElementById("setLogoutBtn")?.addEventListener("click", handleLogout);
    }

    function handleDeleteAccount() {
        openConfirmModal("Delete Account", "Clear your profile and return to the login screen?", () => {
            localStorage.removeItem(STORAGE_KEY);
            window.location.href = "/Home/Login";
        });
    }

    function handleLogout() {
        openConfirmModal("Log Out", "Return to the login screen?", () => { window.location.href = "/Home/Login"; });
    }

    /* ================= AUTH PAGES ================= */
    function initAuthPages() {
        document.querySelectorAll(".js-toggle-password").forEach((btn) => {
            btn.addEventListener("click", () => {
                const target = document.getElementById(btn.getAttribute("data-target"));
                if (!target) return;
                target.type = target.type === "password" ? "text" : "password";
            });
        });

        document.getElementById("bwLoginForm")?.addEventListener("submit", (e) => {
            e.preventDefault();
            const email = document.getElementById("loginEmail").value.trim();
            const pass = document.getElementById("loginPassword").value;
            document.getElementById("loginEmailError").textContent = email.includes("@") ? "" : "Please enter a valid email address.";
            document.getElementById("loginPasswordError").textContent = pass.length >= 6 ? "" : "Password must be at least 6 characters.";
            if (!email.includes("@") || pass.length < 6) return;
            if (app.state?.student) { app.state.student.email = email; saveState(); }
            showToast("Signed in", "success");
            setTimeout(() => { window.location.href = "/"; }, 450);
        });

        document.getElementById("continueDefaultBtn")?.addEventListener("click", () => {
            localStorage.removeItem(STORAGE_KEY);
            window.location.href = "/";
        });

        const regForm = document.getElementById("bwRegisterForm");
        const onbForm = document.getElementById("bwOnboardingForm");
        let pendingFullName = "";
        let pendingEmail = "";

        const syncOnboardAccountType = (type) => {
            const isStu = isStudentAccount(type);
            const stuFields = document.getElementById("onboardStudentFields");
            const workFields = document.getElementById("onboardWorkFields");
            const daysLbl = document.getElementById("onboardDaysLabel");
            const budgetLbl = document.getElementById("onboardBudgetAmountLabel");
            if (stuFields) stuFields.hidden = !isStu;
            if (workFields) workFields.hidden = (type === "Student");
            if (daysLbl) daysLbl.textContent = isStu ? "School days (Optional)" : "Working / active budget days (Optional)";
            if (budgetLbl) budgetLbl.textContent = isStu ? "Allowance amount" : "Expected budget / income";
        };
        document.getElementById("onboardAccountType")?.addEventListener("change", (e) => syncOnboardAccountType(e.target.value));

        regForm?.addEventListener("submit", (e) => {
            e.preventDefault();
            const fn = document.getElementById("regFirstName").value.trim();
            const ln = document.getElementById("regLastName").value.trim();
            const email = document.getElementById("regEmail").value.trim();
            const pass = document.getElementById("regPassword").value;
            const conf = document.getElementById("regConfirmPassword").value;

            document.getElementById("regFirstNameError").textContent = fn ? "" : "First name is required.";
            document.getElementById("regLastNameError").textContent = ln ? "" : "Last name is required.";
            document.getElementById("regEmailError").textContent = email.includes("@") ? "" : "Enter a valid email address.";
            document.getElementById("regPasswordError").textContent = pass.length >= 6 ? "" : "Password must be at least 6 characters.";
            document.getElementById("regConfirmPasswordError").textContent = conf === pass ? "" : "Passwords do not match.";
            if (!fn || !ln || !email.includes("@") || pass.length < 6 || conf !== pass) return;

            pendingFullName = `${fn} ${ln}`;
            pendingEmail = email;
            regForm.hidden = true;
            if (onbForm) {
                onbForm.hidden = false;
                document.getElementById("onboardPreferredName").value = fn;
                syncOnboardAccountType(document.getElementById("onboardAccountType").value);
            }
        });

        onbForm?.addEventListener("submit", (e) => {
            e.preventDefault();
            const prefName = document.getElementById("onboardPreferredName").value.trim();
            const weekly = parseFloat(document.getElementById("onboardWeeklyAllowance").value || "0");
            const monthly = parseFloat(document.getElementById("onboardMonthlyLimit").value || "0");
            document.getElementById("onboardNameError").textContent = prefName ? "" : "Preferred name is required.";
            document.getElementById("onboardWeeklyError").textContent = (!Number.isNaN(weekly) && weekly >= 0) ? "" : "Enter 0 or higher.";
            document.getElementById("onboardMonthlyError").textContent = (!Number.isNaN(monthly) && monthly >= 0) ? "" : "Enter 0 or higher.";
            if (!prefName || Number.isNaN(weekly) || weekly < 0 || Number.isNaN(monthly) || monthly < 0) return;

            const accountType = document.getElementById("onboardAccountType").value;
            const currencyCode = document.getElementById("onboardCurrency").value || "PHP";
            const freshState = createDefaultStateFromServer(null);
            freshState.isCustomProfile = true;
            freshState.student = {
                ...freshState.student,
                fullName: pendingFullName || prefName,
                preferredName: prefName,
                email: pendingEmail || "student@baonwise.ph",
                accountType,
                school: document.getElementById("onboardSchool").value.trim(),
                course: document.getElementById("onboardCourse").value.trim(),
                yearLevel: document.getElementById("onboardYearLevel").value,
                occupation: document.getElementById("onboardOccupation").value.trim(),
                incomeSource: document.getElementById("onboardIncomeSource").value.trim(),
                incomeFrequency: document.getElementById("onboardIncomeFrequency").value
            };
            freshState.weeklyAllowance = weekly;
            freshState.monthlyLimit = monthly;
            freshState.schoolDays = Array.from(document.querySelectorAll("#onboardSchoolDays input:checked")).map((i) => Number(i.value));
            freshState.currencyCode = currencyCode;
            freshState.transactions = [];
            freshState.categoryBudgets = [];
            freshState.savingsGoals = [];

            localStorage.setItem("baonwise_currency", currencyCode);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(freshState));
            showToast(`Welcome, ${prefName}!`, "success");
            setTimeout(() => { window.location.href = "/"; }, 450);
        });
    }

    /* ================= ADD / EDIT TRANSACTION MODAL ================= */
    function populateModalCategories(type, selectedVal = "") {
        const select = document.getElementById("txCategorySelect");
        if (!select) return;
        const list = (app.state.categories[type] || []).filter((c) => !c.archived || c.name === selectedVal).map((c) => c.name);
        select.innerHTML = list.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
        if (selectedVal && list.includes(selectedVal)) select.value = selectedVal;
    }

    function openTransactionModalForEdit(tx) {
        document.getElementById("txEditIdInput").value = tx.id;
        document.getElementById("addTxModalTitle").textContent = "Edit Transaction";
        document.getElementById("submitAddTxLabel").textContent = "Update Transaction";
        const radio = document.querySelector(`input[name="Type"][value="${tx.type}"]`);
        if (radio) radio.checked = true;
        populateModalCategories(tx.type, tx.category);
        document.getElementById("txDescriptionInput").value = tx.description;
        document.getElementById("txAmountInput").value = tx.amount;
        document.getElementById("txDateInput").value = tx.date;
        document.getElementById("txNotesInput").value = tx.notes || "";
        openModal("addTxModalBackdrop");
    }

    function initAddTransactionModal() {
        const form = document.getElementById("addTransactionForm");
        if (!form) return;

        document.getElementById("openAddTxModalBtn")?.addEventListener("click", () => {
            form.reset();
            document.getElementById("txEditIdInput").value = "";
            document.getElementById("addTxModalTitle").textContent = "Add Transaction";
            document.getElementById("submitAddTxLabel").textContent = "Save Transaction";
            document.getElementById("txDateInput").value = toIsoDate(new Date());
            populateModalCategories("expense");
            openModal("addTxModalBackdrop");
            document.getElementById("txDescriptionInput")?.focus();
        });
        document.getElementById("closeAddTxModalBtn")?.addEventListener("click", () => closeModal("addTxModalBackdrop"));
        document.getElementById("cancelAddTxBtn")?.addEventListener("click", () => closeModal("addTxModalBackdrop"));
        document.querySelectorAll('input[name="Type"]').forEach((r) => r.addEventListener("change", (e) => populateModalCategories(e.target.value)));

        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const editId = document.getElementById("txEditIdInput").value;
            const payload = {
                Type: document.querySelector('input[name="Type"]:checked')?.value || "expense",
                Description: document.getElementById("txDescriptionInput")?.value.trim() || "",
                Amount: parseFloat(document.getElementById("txAmountInput")?.value || "0"),
                Category: document.getElementById("txCategorySelect")?.value || "Others",
                Date: document.getElementById("txDateInput")?.value || toIsoDate(new Date()),
                Notes: document.getElementById("txNotesInput")?.value.trim() || ""
            };

            document.getElementById("txDescriptionError").textContent = payload.Description ? "" : "Description is required.";
            document.getElementById("txAmountError").textContent = (!Number.isNaN(payload.Amount) && payload.Amount > 0) ? "" : "Enter an amount above 0.";
            document.getElementById("txDateError").textContent = payload.Date ? "" : "Date is required.";
            if (!payload.Description || Number.isNaN(payload.Amount) || payload.Amount <= 0 || !payload.Date) return;

            if (editId) {
                const idx = app.state.transactions.findIndex((t) => t.id === editId);
                if (idx >= 0) {
                    app.state.transactions[idx] = { ...app.state.transactions[idx], description: payload.Description, category: payload.Category, date: payload.Date, type: payload.Type, amount: payload.Amount, notes: payload.Notes };
                    saveState(); evaluateNotifications(); refreshCurrentPage(); closeModal("addTxModalBackdrop"); showToast("Transaction updated.", "success");
                }
                return;
            }

            try {
                const token = form.querySelector('input[name="__RequestVerificationToken"]')?.value;
                const res = await fetch(form.getAttribute("action") || "/Home/AddTransaction", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", ...(token ? { RequestVerificationToken: token } : {}) },
                    body: JSON.stringify(payload)
                });
                if (!res.ok) {
                    const errBody = await res.json().catch(() => ({}));
                    showToast(errBody.message || "Could not save transaction.", "danger");
                    return;
                }
                const data = await res.json();
                app.state.transactions.unshift({
                    id: data?.transaction?.id || `tx-${Date.now()}`,
                    description: payload.Description, category: payload.Category, date: payload.Date,
                    type: payload.Type, amount: payload.Amount, notes: payload.Notes
                });
                saveState(); evaluateNotifications(); refreshCurrentPage(); closeModal("addTxModalBackdrop"); showToast("Transaction added!", "success");
            } catch {
                showToast("Network error while saving transaction.", "danger");
            }
        });
    }

    function refreshCurrentPage() {
        const page = document.body.getAttribute("data-page");
        if (page === "Home") {
            const insightsPanel = document.getElementById("homeInsightsPanel");
            const insightsBtn = document.getElementById("toggleHomeInsightsBtn");
            const insightsLabel = document.getElementById("toggleHomeInsightsLabel");
            insightsBtn?.addEventListener("click", () => {
                if (!insightsPanel) return;
                const willShow = insightsPanel.hidden;
                insightsPanel.hidden = !willShow;
                insightsBtn.setAttribute("aria-expanded", String(willShow));
                if (insightsLabel) insightsLabel.textContent = willShow ? "Hide Charts & Insights" : "Show Charts & Insights";
                if (willShow) setTimeout(renderHomeCharts, 30);
            });
            renderHomePage();
        }
        if (page === "WeeklyBudget") renderWeeklyBudgetPage();
        if (page === "Transactions") renderTransactionsPage();
        if (page === "BudgetsGoals") renderBudgetsGoalsPage();
        if (page === "Analytics") renderAnalyticsPage();
        if (page === "Settings") renderSettingsPage();
    }

    /* ================= SHELL INTERACTIONS ================= */
    function initShellInteractions() {
        const sidebar = document.getElementById("appSidebar");
        const backdrop = document.getElementById("sidebarBackdrop");
        const menuBtn = document.getElementById("mobileMenuToggleBtn");
        if (sidebar && backdrop && menuBtn) {
            const closeDrawer = () => { sidebar.classList.remove("is-open"); backdrop.classList.remove("is-visible"); menuBtn.setAttribute("aria-expanded", "false"); };
            menuBtn.addEventListener("click", () => { const open = sidebar.classList.toggle("is-open"); backdrop.classList.toggle("is-visible", open); menuBtn.setAttribute("aria-expanded", String(open)); });
            backdrop.addEventListener("click", closeDrawer);
        }

        document.getElementById("themeToggleBtn")?.addEventListener("click", () => {
            applyTheme((document.documentElement.getAttribute("data-theme") || "light") === "light" ? "dark" : "light");
        });

        document.getElementById("globalCurrencySelect")?.addEventListener("change", (e) => {
            app.state.currencyCode = e.target.value;
            localStorage.setItem("baonwise_currency", e.target.value);
            saveState(); syncProfileChrome(); refreshCurrentPage(); evaluateNotifications();
            showToast(`Display currency set to ${e.target.value}`, "info");
        });

        const setupDropdown = (btnId, panelId) => {
            const btn = document.getElementById(btnId);
            const panel = document.getElementById(panelId);
            if (!btn || !panel) return;
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                const willOpen = panel.hidden;
                document.querySelectorAll(".bw-dropdown-panel").forEach((p) => { p.hidden = true; });
                panel.hidden = !willOpen;
                btn.setAttribute("aria-expanded", String(willOpen));
            });
            panel.addEventListener("click", (e) => e.stopPropagation());
        };
        setupDropdown("notificationBellBtn", "notificationDropdownPanel");
        setupDropdown("accountMenuBtn", "accountDropdownPanel");
        document.addEventListener("click", () => document.querySelectorAll(".bw-dropdown-panel").forEach((p) => { p.hidden = true; }));

        document.getElementById("notifFilterTabs")?.addEventListener("click", (e) => {
            const tab = e.target.closest(".bw-notif-tab");
            if (!tab) return;
            app.notifFilter = tab.getAttribute("data-filter") || "all";
            document.querySelectorAll(".bw-notif-tab").forEach((t) => t.classList.toggle("is-active", t === tab));
            renderNotifications();
        });

        document.getElementById("markAllNotifsReadBtn")?.addEventListener("click", () => {
            (app.state.notifications || []).forEach((n) => { n.read = true; });
            saveState(); renderNotifications();
        });

        document.getElementById("notificationList")?.addEventListener("click", (e) => {
            const readBtn = e.target.closest(".js-notif-read");
            if (readBtn) {
                e.stopPropagation();
                const n = app.state.notifications.find((x) => x.key === readBtn.getAttribute("data-key"));
                if (n) { n.read = true; saveState(); renderNotifications(); }
                return;
            }
            const disBtn = e.target.closest(".js-notif-dismiss");
            if (disBtn) {
                e.stopPropagation();
                const n = app.state.notifications.find((x) => x.key === disBtn.getAttribute("data-key"));
                if (n) { n.dismissed = true; saveState(); renderNotifications(); }
                return;
            }
            const item = e.target.closest(".bw-notif-item");
            if (item) {
                const key = item.getAttribute("data-key");
                const href = item.getAttribute("data-href");
                const n = app.state.notifications.find((x) => x.key === key);
                if (n) { n.read = true; saveState(); }
                if (href) window.location.href = href;
            }
        });

        document.getElementById("topbarLogoutBtn")?.addEventListener("click", handleLogout);
        document.getElementById("bwConfirmOkBtn")?.addEventListener("click", () => {
            const cb = app.confirmCallback; app.confirmCallback = null; closeModal("bwConfirmModalBackdrop");
            if (typeof cb === "function") cb();
        });
        ["bwConfirmCancelBtn", "bwConfirmCloseBtn"].forEach((id) => {
            document.getElementById(id)?.addEventListener("click", () => { app.confirmCallback = null; closeModal("bwConfirmModalBackdrop"); });
        });
        document.querySelectorAll(".js-close-modal").forEach((btn) => btn.addEventListener("click", () => closeModal(btn.getAttribute("data-modal"))));
        document.querySelectorAll(".bw-modal-backdrop").forEach((bd) => bd.addEventListener("click", (e) => { if (e.target === bd) closeModal(bd.id); }));
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                closeAllModals();
                document.querySelectorAll(".bw-dropdown-panel").forEach((p) => { p.hidden = true; });
                document.querySelectorAll(".bw-row-menu").forEach((m) => { m.hidden = true; });
                document.getElementById("appSidebar")?.classList.remove("is-open");
                document.getElementById("sidebarBackdrop")?.classList.remove("is-visible");
            }
        });
    }

    document.addEventListener("DOMContentLoaded", () => {
        loadState();
        applyTheme(app.state.themePreference || "light");
        syncProfileChrome();
        initShellInteractions();
        initAddTransactionModal();

        const page = document.body.getAttribute("data-page");
        if (page === "Auth") { initAuthPages(); return; }
        evaluateNotifications();
        if (page === "Home") {
            const insightsPanel = document.getElementById("homeInsightsPanel");
            const insightsBtn = document.getElementById("toggleHomeInsightsBtn");
            const insightsLabel = document.getElementById("toggleHomeInsightsLabel");
            insightsBtn?.addEventListener("click", () => {
                if (!insightsPanel) return;
                const willShow = insightsPanel.hidden;
                insightsPanel.hidden = !willShow;
                insightsBtn.setAttribute("aria-expanded", String(willShow));
                if (insightsLabel) insightsLabel.textContent = willShow ? "Hide Charts & Insights" : "Show Charts & Insights";
                if (willShow) setTimeout(renderHomeCharts, 30);
            });
            renderHomePage();
        }
        if (page === "WeeklyBudget") { initWeeklyBudgetEvents(); renderWeeklyBudgetPage(); }
        if (page === "Transactions") { initTransactionsEvents(); renderTransactionsPage(); }
        if (page === "BudgetsGoals") { initBudgetsGoalsEvents(); renderBudgetsGoalsPage(); }
        if (page === "Analytics") { initAnalyticsEvents(); renderAnalyticsPage(); }
        if (page === "Settings") { initSettingsEvents(); renderSettingsPage(); }
    });

    window.BaonWise = { showToast };
})();
