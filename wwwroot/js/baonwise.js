
(function () {
    "use strict";

    const CURRENCIES = {
        PHP: { symbol: "₱", rate: 1 },
        USD: { symbol: "$", rate: 0.018 },
        EUR: { symbol: "€", rate: 0.016 },
        JPY: { symbol: "¥", rate: 2.65 },
        SGD: { symbol: "S$", rate: 0.024 }
    };

    const CATEGORY_GROUPS = {
        expense: [
            "Food & Baon",
            "Transportation",
            "School Supplies",
            "Utilities & Load",
            "Housing & Dorm",
            "Personal & Org",
            "Other"
        ],
        income: [
            "Allowance",
            "Side Hustle",
            "Scholarship",
            "Gift & Bonus"
        ]
    };

    const state = {
        currencyCode: localStorage.getItem("baonwise_currency") || "PHP",
        theme: localStorage.getItem("baonwise_theme") || "light",
        dashboard: null,
        charts: {
            bar: null,
            donut: null,
            line: null
        }
    };

    function getCurrencyMeta() {
        return CURRENCIES[state.currencyCode] || CURRENCIES.PHP;
    }

    function formatMoneyFromPhp(phpAmount, withExplicitPlus = false) {
        const meta = getCurrencyMeta();
        const converted = phpAmount * meta.rate;
        const absFormatted = Math.abs(converted).toLocaleString("en-US", {
            minimumFractionDigits: state.currencyCode === "JPY" ? 0 : 2,
            maximumFractionDigits: state.currencyCode === "JPY" ? 0 : 2
        });
        if (converted < 0) return `-${meta.symbol}${absFormatted}`;
        if (withExplicitPlus && converted > 0) return `+${meta.symbol}${absFormatted}`;
        return `${meta.symbol}${absFormatted}`;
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
        }, 3000);
    }

    function escapeHtml(text) {
        if (!text) return "";
        return String(text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    /* ================= GREETING & THEME ================= */
    function updateDynamicGreeting() {
    const greetingEl = document.getElementById("welcomeGreeting");

    if (!greetingEl) return;

    const firstName = state.dashboard?.student?.firstName || "J";

    greetingEl.textContent = `Hi, ${firstName}!`;
}

    function applyTheme(theme) {
        state.theme = theme;
        document.documentElement.setAttribute("data-theme", theme);
        localStorage.setItem("baonwise_theme", theme);
        renderAllCharts();
    }

    function initThemeToggle() {
        applyTheme(state.theme);
        const btn = document.getElementById("themeToggleBtn");
        if (!btn) return;
        btn.addEventListener("click", () => {
            applyTheme(state.theme === "light" ? "dark" : "light");
        });
    }

    /* ================= SIDEBAR MOBILE DRAWER ================= */
    function initMobileSidebar() {
        const sidebar = document.getElementById("appSidebar");
        const backdrop = document.getElementById("sidebarBackdrop");
        const openBtn = document.getElementById("mobileMenuToggleBtn");
        if (!sidebar || !backdrop || !openBtn) return;

        const closeDrawer = () => {
            sidebar.classList.remove("is-open");
            backdrop.classList.remove("is-visible");
        };

        openBtn.addEventListener("click", () => {
            sidebar.classList.toggle("is-open");
            backdrop.classList.toggle("is-visible");
        });

        backdrop.addEventListener("click", closeDrawer);
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") closeDrawer();
        });
    }

    /* ================= CURRENCY SWITCHER ================= */
    function applyCurrencyToDom() {
        const meta = getCurrencyMeta();
        document.querySelectorAll(".js-currency-symbol").forEach((el) => {
            el.textContent = meta.symbol;
        });

        document.querySelectorAll(".js-money").forEach((el) => {
            const raw = parseFloat(el.getAttribute("data-php"));
            if (!Number.isNaN(raw)) {
                const usePlus = el.id === "netCashFlowAmount" || el.classList.contains("bw-tx-amount");
                el.textContent = formatMoneyFromPhp(raw, usePlus);
            }
        });

        document.querySelectorAll(".js-money-label").forEach((el) => {
            const raw = parseFloat(el.getAttribute("data-php"));
            if (!Number.isNaN(raw)) {
                el.textContent = raw >= 0
                    ? `Remaining: ${formatMoneyFromPhp(raw)}`
                    : `Over by: ${formatMoneyFromPhp(Math.abs(raw))}`;
            }
        });

        renderAllCharts();
    }

    function initCurrencySelector() {
        const select = document.getElementById("globalCurrencySelect");
        if (!select) return;
        select.value = state.currencyCode;
        applyCurrencyToDom();

        select.addEventListener("change", (e) => {
            state.currencyCode = e.target.value;
            localStorage.setItem("baonwise_currency", state.currencyCode);
            applyCurrencyToDom();
            showToast(`Display currency switched to ${state.currencyCode}`, "info");
        });
    }

    /* ================= CHART.JS VISUALIZATIONS ================= */
    function getChartPalette() {
        const isDark = state.theme === "dark";
        return {
            text: isDark ? "#c8d3dd" : "#28343E",
            muted: isDark ? "#9eb0bf" : "#64717d",
            grid: isDark ? "rgba(255, 255, 255, 0.08)" : "rgba(40, 52, 62, 0.07)",
            slate: "#456882",
            dusty: "#9BB4C8",
            espresso: "#604536",
            cardBg: isDark ? "#1f262d" : "#FFFFFF"
        };
    }

    function renderAllCharts() {
        if (!state.dashboard || typeof Chart === "undefined") return;
        renderIncomeExpenseBarChart();
        renderExpenseBreakdownDonut();
        renderDailyTrajectoryLineChart();
    }

    function renderIncomeExpenseBarChart() {
        const canvas = document.getElementById("incomeExpenseBarChart");
        if (!canvas) return;
        if (state.charts.bar) state.charts.bar.destroy();

        const colors = getChartPalette();
        const meta = getCurrencyMeta();
        const series = state.dashboard.cashFlowSeries || [];

        state.charts.bar = new Chart(canvas, {
            type: "bar",
            data: {
                labels: series.map((p) => p.monthLabel),
                datasets: [
                    {
                        label: "Income",
                        data: series.map((p) => Number((p.income * meta.rate).toFixed(2))),
                        backgroundColor: colors.slate,
                        borderRadius: 6,
                        barPercentage: 0.72
                    },
                    {
                        label: "Expenses",
                        data: series.map((p) => Number((p.expenses * meta.rate).toFixed(2))),
                        backgroundColor: colors.dusty,
                        borderRadius: 6,
                        barPercentage: 0.72
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: "top",
                        align: "end",
                        labels: {
                            color: colors.text,
                            usePointStyle: true,
                            pointStyle: "circle",
                            font: { family: "Plus Jakarta Sans", weight: "600", size: 12 }
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => ` ${ctx.dataset.label}: ${meta.symbol}${Number(ctx.raw).toLocaleString()}`
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { color: colors.muted, font: { family: "Plus Jakarta Sans", weight: "600" } }
                    },
                    y: {
                        grid: { color: colors.grid },
                        ticks: {
                            color: colors.muted,
                            font: { family: "Plus Jakarta Sans" },
                            callback: (val) => `${meta.symbol}${val}`
                        }
                    }
                }
            }
        });
    }

    function renderExpenseBreakdownDonut() {
        const canvas = document.getElementById("expenseBreakdownDonutChart");
        if (!canvas) return;
        if (state.charts.donut) state.charts.donut.destroy();

        const colors = getChartPalette();
        const meta = getCurrencyMeta();
        const slices = state.dashboard.expenseBreakdown || [];

        state.charts.donut = new Chart(canvas, {
            type: "doughnut",
            data: {
                labels: slices.map((s) => s.category),
                datasets: [
                    {
                        data: slices.map((s) => Number((s.amount * meta.rate).toFixed(2))),
                        backgroundColor: slices.map((s) => s.colorHex),
                        borderColor: colors.cardBg,
                        borderWidth: 2
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: "70%",
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => ` ${ctx.label}: ${meta.symbol}${Number(ctx.raw).toLocaleString()}`
                        }
                    }
                }
            }
        });
    }

    function renderDailyTrajectoryLineChart() {
        const canvas = document.getElementById("dailyTrajectoryLineChart");
        if (!canvas) return;
        if (state.charts.line) state.charts.line.destroy();

        const colors = getChartPalette();
        const meta = getCurrencyMeta();
        const points = state.dashboard.dailySpendingTrajectory || [];

        state.charts.line = new Chart(canvas, {
            type: "line",
            data: {
                labels: points.map((p) => p.dayLabel),
                datasets: [
                    {
                        label: "Daily Expenses",
                        data: points.map((p) => Number((p.amount * meta.rate).toFixed(2))),
                        borderColor: colors.slate,
                        backgroundColor: "rgba(155, 180, 200, 0.25)",
                        fill: true,
                        tension: 0.35,
                        pointRadius: 4,
                        pointHoverRadius: 6,
                        pointBackgroundColor: colors.espresso
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => ` Spent: ${meta.symbol}${Number(ctx.raw).toLocaleString()}`
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { color: colors.muted, font: { family: "Plus Jakarta Sans", size: 11 } }
                    },
                    y: {
                        grid: { color: colors.grid },
                        ticks: {
                            color: colors.muted,
                            font: { family: "Plus Jakarta Sans" },
                            callback: (val) => `${meta.symbol}${val}`
                        }
                    }
                }
            }
        });
    }

    /* ================= ADD TRANSACTION MODAL ================= */
    function populateModalCategories(type) {
        const select = document.getElementById("txCategorySelect");
        if (!select) return;
        const list = CATEGORY_GROUPS[type] || CATEGORY_GROUPS.expense;
        select.innerHTML = list.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    }

    function updateDashboardDomFromState() {
        const d = state.dashboard;
        if (!d) return;

        const setMoneyAttr = (id, phpVal) => {
            const el = document.getElementById(id);
            if (el) el.setAttribute("data-php", phpVal);
        };

        setMoneyAttr("kpiWeeklyAllowance", d.weeklyAllowance);
        setMoneyAttr("kpiWeeklyRemaining", d.weeklyRemainingBalance);
        setMoneyAttr("kpiMonthlyIncome", d.monthlyIncome);
        setMoneyAttr("kpiMonthlyExpenses", d.monthlyExpenses);

        const incCountEl = document.getElementById("kpiIncomeCount");
        if (incCountEl) incCountEl.textContent = `${d.monthlyIncomeCount} inflow log(s) this month`;
        const expCountEl = document.getElementById("kpiExpenseCount");
        if (expCountEl) expCountEl.textContent = `${d.monthlyExpenseCount} expense log(s) this month`;

        // Monitoring cards
        const guidanceHeadline = document.getElementById("guidanceHeadline");
        const guidanceTip = document.getElementById("guidanceTipText");
        const guidanceBadge = document.getElementById("guidanceStatusBadge");
        if (guidanceHeadline) guidanceHeadline.textContent = d.spendingGuidance.headline;
        if (guidanceTip) guidanceTip.textContent = d.spendingGuidance.tipMessage;
        if (guidanceBadge) guidanceBadge.textContent = d.spendingGuidance.statusBadge;
        setMoneyAttr("guidanceSafeLimit", d.spendingGuidance.safeDailyLimit);
        setMoneyAttr("guidanceSpentToday", d.spendingGuidance.spentToday);

        setMoneyAttr("budgetLimitSpent", d.monthlyBudgetLimit.spentAmount);
        setMoneyAttr("budgetLimitCap", d.monthlyBudgetLimit.limitAmount);

        const pct = Math.min(100, d.monthlyBudgetLimit.percentUsed);
        const fill = document.getElementById("budgetLimitProgressFill");
        if (fill) {
            fill.style.width = `${pct}%`;
            fill.className = `bw-progress-fill is-${d.monthlyBudgetLimit.statusTone}`;
        }
        const pctText = document.getElementById("budgetLimitPercentText");
        if (pctText) pctText.textContent = `${d.monthlyBudgetLimit.percentUsed}% of budget used`;
        const remText = document.getElementById("budgetLimitRemainingText");
        if (remText) remText.setAttribute("data-php", d.monthlyBudgetLimit.remainingAmount);

        const limitBadge = document.getElementById("budgetLimitStatusBadge");
        if (limitBadge) {
            limitBadge.textContent = d.monthlyBudgetLimit.statusLabel;
            limitBadge.className = `bw-status-badge is-${d.monthlyBudgetLimit.statusTone}`;
        }

        // Net Cash Flow
        setMoneyAttr("netCashFlowAmount", d.netCashFlow.netAmount);
        setMoneyAttr("netCashFlowInflow", d.netCashFlow.totalInflow);
        setMoneyAttr("netCashFlowOutflow", d.netCashFlow.totalOutflow);
        const srEl = document.getElementById("netCashFlowSavingsRate");
        if (srEl) srEl.textContent = `${d.netCashFlow.savingsRatePercent}%`;

        // Expense Breakdown Legend
        const legendEl = document.getElementById("expenseBreakdownLegend");
        if (legendEl && Array.isArray(d.expenseBreakdown)) {
            legendEl.innerHTML = d.expenseBreakdown.map((slice) => `
                <div class="bw-legend-row">
                    <span class="bw-legend-label">
                        <span class="bw-legend-dot" style="background-color: ${escapeHtml(slice.colorHex)};"></span>
                        <span>${escapeHtml(slice.category)}</span>
                    </span>
                    <span class="bw-legend-val">
                        <strong class="js-money" data-php="${slice.amount}"></strong>
                        <span class="bw-muted-xs">(${slice.percentage}%)</span>
                    </span>
                </div>
            `).join("");
        }

        // Recent transactions table (5 latest)
        const tbody = document.getElementById("recentTransactionsTbody");
        if (tbody && Array.isArray(d.recentTransactions)) {
            tbody.innerHTML = d.recentTransactions.slice(0, 5).map((tx) => {
                const isIncome = tx.type === "income";
                const signedPhp = isIncome ? tx.amount : -tx.amount;
                const formattedDate = new Date(tx.date).toLocaleDateString("en-US", {
                    month: "short", day: "2-digit", year: "numeric"
                });
                return `
                    <tr>
                        <td>
                            <div class="bw-tx-title">${escapeHtml(tx.description)}</div>
                            ${tx.notes ? `<div class="bw-tx-note">${escapeHtml(tx.notes)}</div>` : ""}
                        </td>
                        <td><span class="bw-cat-chip">${escapeHtml(tx.category)}</span></td>
                        <td class="bw-muted-sm">${formattedDate}</td>
                        <td><span class="bw-type-badge ${isIncome ? "is-income" : "is-expense"}">${isIncome ? "Income" : "Expense"}</span></td>
                        <td class="bw-text-right bw-tx-amount ${isIncome ? "is-positive" : "is-negative"} js-money" data-php="${signedPhp}"></td>
                    </tr>
                `;
            }).join("");
        }

        applyCurrencyToDom();
    }

    function applyLocalMockTransaction(payload) {
        const d = state.dashboard;
        if (!d) return;
        const amt = Number(payload.Amount);
        const isIncome = payload.Type === "income";

        if (isIncome) {
            d.monthlyIncome += amt;
            d.monthlyIncomeCount += 1;
            d.netCashFlow.totalInflow += amt;
        } else {
            d.monthlyExpenses += amt;
            d.monthlyExpenseCount += 1;
            d.weeklySpent += amt;
            d.weeklyRemainingBalance = d.weeklyAllowance - d.weeklySpent;
            d.monthlyBudgetLimit.spentAmount = d.monthlyExpenses;
            d.monthlyBudgetLimit.remainingAmount = d.monthlyBudgetLimit.limitAmount - d.monthlyExpenses;
            d.monthlyBudgetLimit.percentUsed = Math.round((d.monthlyExpenses / d.monthlyBudgetLimit.limitAmount) * 100);
            d.spendingGuidance.spentToday += amt;
            d.netCashFlow.totalOutflow += amt;
        }

        d.netCashFlow.netAmount = d.netCashFlow.totalInflow - d.netCashFlow.totalOutflow;
        d.netCashFlow.savingsRatePercent = d.netCashFlow.totalInflow > 0
            ? Number(((d.netCashFlow.netAmount / d.netCashFlow.totalInflow) * 100).toFixed(1))
            : 0;

        d.recentTransactions.unshift({
            id: `tx-${Date.now()}`,
            description: payload.Description,
            category: payload.Category,
            date: payload.Date,
            type: payload.Type,
            amount: amt,
            notes: payload.Notes
        });

        updateDashboardDomFromState();
    }

    function initAddTransactionModal() {
        const backdrop = document.getElementById("addTxModalBackdrop");
        const openBtn = document.getElementById("openAddTxModalBtn");
        const closeBtn = document.getElementById("closeAddTxModalBtn");
        const cancelBtn = document.getElementById("cancelAddTxBtn");
        const form = document.getElementById("addTransactionForm");
        if (!backdrop || !form) return;

        const openModal = () => {
            backdrop.classList.add("is-open");
            backdrop.setAttribute("aria-hidden", "false");
            document.getElementById("txDescriptionInput")?.focus();
        };

        const closeModal = () => {
            backdrop.classList.remove("is-open");
            backdrop.setAttribute("aria-hidden", "true");
        };

        if (openBtn) openBtn.addEventListener("click", openModal);
        if (closeBtn) closeBtn.addEventListener("click", closeModal);
        if (cancelBtn) cancelBtn.addEventListener("click", closeModal);
        backdrop.addEventListener("click", (e) => {
            if (e.target === backdrop) closeModal();
        });

        document.querySelectorAll('input[name="Type"]').forEach((radio) => {
            radio.addEventListener("change", (e) => populateModalCategories(e.target.value));
        });

        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const payload = {
                Type: document.querySelector('input[name="Type"]:checked')?.value || "expense",
                Description: document.getElementById("txDescriptionInput")?.value.trim() || "",
                Amount: parseFloat(document.getElementById("txAmountInput")?.value || "0"),
                Category: document.getElementById("txCategorySelect")?.value || "Food & Baon",
                Date: document.getElementById("txDateInput")?.value || new Date().toISOString().slice(0, 10),
                Notes: document.getElementById("txNotesInput")?.value.trim() || ""
            };

            if (!payload.Description || Number.isNaN(payload.Amount) || payload.Amount <= 0) {
                showToast("Please enter a valid description and amount.", "danger");
                return;
            }

            try {
                const token = form.querySelector('input[name="__RequestVerificationToken"]')?.value;
                const res = await fetch(form.getAttribute("action") || "/Home/AddTransaction", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        ...(token ? { RequestVerificationToken: token } : {})
                    },
                    body: JSON.stringify(payload)
                });

                if (res.ok) {
                    const data = await res.json();
                    if (data.success && data.dashboard) {
                        state.dashboard = data.dashboard;
                        updateDashboardDomFromState();
                    }
                } else {
                    applyLocalMockTransaction(payload);
                }
            } catch (_) {
                applyLocalMockTransaction(payload);
            }

            form.reset();
            populateModalCategories("expense");
            closeModal();
            showToast("Transaction added to BaonWise!", "success");
        });
    }

    /* ================= BOOTSTRAP ================= */
    document.addEventListener("DOMContentLoaded", () => {
        const stateScript = document.getElementById("baonwiseInitialState");
        if (stateScript) {
            try {
                state.dashboard = JSON.parse(stateScript.textContent);
            } catch (err) {
                console.error("Failed to parse initial BaonWise state:", err);
            }
        }

        updateDynamicGreeting();
        initThemeToggle();
        initMobileSidebar();
        initCurrencySelector();
        initAddTransactionModal();
        renderAllCharts();
    });

    window.BaonWise = { showToast };
})();
