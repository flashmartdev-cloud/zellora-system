import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

const supabase = SUPABASE_URL && SUPABASE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_KEY)
    : null;

let designs = [];
let sales = [];
let expenses = [];
let salesChartObj = null;
let chartPeriod = 'daily';
let confirmPromiseResolver = null;
let realtimeChannel = null;
let refreshTimer = null;

const money = (value) => Number(value || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

const escapeHtml = (value) => String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

function parseLocalDate(dateString) {
    return new Date(`${dateString}T00:00:00`);
}

function localDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function setSyncStatus(label, type = 'online') {
    const el = document.getElementById('sync-status');
    const dot = document.getElementById('sync-dot');
    const styles = {
        online: ['bg-emerald-500/10 text-emerald-400 border-emerald-500/20', 'bg-emerald-400 animate-ping'],
        loading: ['bg-amber-500/10 text-amber-400 border-amber-500/20', 'bg-amber-400 animate-pulse'],
        offline: ['bg-rose-500/10 text-rose-400 border-rose-500/20', 'bg-rose-400'],
    };
    const [box, point] = styles[type] || styles.online;
    el.className = `inline-flex items-center px-3 py-1 rounded-full text-xs font-medium border ${box}`;
    dot.className = `w-1.5 h-1.5 mr-1.5 rounded-full ${point}`;
    el.lastChild.textContent = ` ${label}`;
}

function notify(title, message, type = 'success') {
    const toast = document.getElementById('toast');
    const iconBg = document.getElementById('toast-icon-bg');
    const icon = document.getElementById('toast-icon');
    document.getElementById('toast-title').innerText = title;
    document.getElementById('toast-message').innerText = message;

    if (type === 'success') {
        iconBg.className = 'p-2 rounded-lg text-white bg-emerald-500';
        icon.className = 'fa-solid fa-circle-check';
    } else if (type === 'error') {
        iconBg.className = 'p-2 rounded-lg text-white bg-rose-500';
        icon.className = 'fa-solid fa-circle-exclamation';
    } else {
        iconBg.className = 'p-2 rounded-lg text-white bg-indigo-500';
        icon.className = 'fa-solid fa-info';
    }

    toast.classList.remove('translate-y-12', 'opacity-0', 'pointer-events-none');
    toast.classList.add('translate-y-0', 'opacity-100');
    setTimeout(() => {
        toast.classList.add('translate-y-12', 'opacity-0', 'pointer-events-none');
        toast.classList.remove('translate-y-0', 'opacity-100');
    }, 3500);
}

function customConfirm(title, message) {
    return new Promise((resolve) => {
        document.getElementById('confirm-title').innerText = title;
        document.getElementById('confirm-message').innerText = message;
        document.getElementById('confirm-modal').classList.remove('hidden');
        confirmPromiseResolver = resolve;
    });
}

document.getElementById('confirm-ok').addEventListener('click', () => {
    document.getElementById('confirm-modal').classList.add('hidden');
    confirmPromiseResolver?.(true);
    confirmPromiseResolver = null;
});

document.getElementById('confirm-cancel').addEventListener('click', () => {
    document.getElementById('confirm-modal').classList.add('hidden');
    confirmPromiseResolver?.(false);
    confirmPromiseResolver = null;
});

function normalizeDesign(row) {
    return {
        id: row.id,
        name: row.name,
        front: row.front_print || '',
        back: row.back_print || '',
        cost: Number(row.unit_cost || 0),
        packaging: Number(row.packaging_cost || 0),
        retail: Number(row.retail_price || 0),
        sizes: {
            S: Number(row.sizes?.S || 0),
            M: Number(row.sizes?.M || 0),
            L: Number(row.sizes?.L || 0),
            XL: Number(row.sizes?.XL || 0),
            XXL: Number(row.sizes?.XXL || 0),
        },
        createdAt: row.created_at,
    };
}

function normalizeSale(row) {
    return {
        id: row.id,
        designId: row.design_id,
        designName: row.design_name,
        backPrint: row.back_print || '',
        size: row.size,
        qty: Number(row.qty || 0),
        price: Number(row.unit_price || 0),
        discount: Number(row.discount || 0),
        total: Number(row.total || 0),
        unitCost: Number(row.unit_cost || 0),
        packagingCost: Number(row.packaging_cost || 0),
        date: row.sale_date,
        createdAt: row.created_at,
    };
}

function normalizeTransaction(row) {
    return {
        id: row.id,
        type: row.type,
        description: row.description,
        category: row.category,
        date: row.transaction_date,
        amount: Number(row.amount || 0),
        createdAt: row.created_at,
    };
}

async function loadAllData({ silent = false } = {}) {
    if (!silent) setSyncStatus('Syncing...', 'loading');

    const [designResult, salesResult, transactionResult] = await Promise.all([
        supabase.from('designs').select('*').order('created_at', { ascending: false }),
        supabase.from('sales').select('*').order('created_at', { ascending: false }),
        supabase.from('transactions').select('*').order('created_at', { ascending: false }),
    ]);

    const error = designResult.error || salesResult.error || transactionResult.error;
    if (error) {
        console.error(error);
        setSyncStatus('Sync failed', 'offline');
        notify('Database Error', error.message, 'error');
        return;
    }

    designs = (designResult.data || []).map(normalizeDesign);
    sales = (salesResult.data || []).map(normalizeSale);
    expenses = (transactionResult.data || []).map(normalizeTransaction);

    renderEverything();
    setSyncStatus('Live Sync Active', 'online');
}

function renderEverything() {
    updateDashboardStats();
    renderSalesChart();
    renderStockTable();
    renderLedgerTable();
}

function scheduleRealtimeRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => loadAllData({ silent: true }), 250);
}

function subscribeToRealtime() {
    if (realtimeChannel) supabase.removeChannel(realtimeChannel);

    realtimeChannel = supabase
        .channel('zellora-live-data')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'designs' }, scheduleRealtimeRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'sales' }, scheduleRealtimeRefresh)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, scheduleRealtimeRefresh)
        .subscribe((status) => {
            if (status === 'SUBSCRIBED') setSyncStatus('Live Sync Active', 'online');
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setSyncStatus('Realtime reconnecting', 'offline');
        });
}

function switchTab(tabId) {
    const tabs = ['dashboard', 'stock', 'sales', 'ledger'];
    tabs.forEach((tab) => {
        const content = document.getElementById(`content-${tab}`);
        const button = document.getElementById(`tab-${tab}`);
        const active = tab === tabId;
        content.classList.toggle('hidden', !active);
        button.className = active
            ? 'flex-1 min-w-[100px] py-2 px-3 rounded-lg text-sm font-medium transition duration-200 bg-indigo-600 text-white flex items-center justify-center space-x-2'
            : 'flex-1 min-w-[100px] py-2 px-3 rounded-lg text-sm font-medium transition duration-200 text-slate-400 hover:text-slate-200 flex items-center justify-center space-x-2';
    });

    if (tabId === 'dashboard') {
        updateDashboardStats();
        renderSalesChart();
    } else if (tabId === 'stock') {
        renderStockTable();
    } else if (tabId === 'sales') {
        populateSaleFormDesignDropdown();
        document.getElementById('sale-date').value = localDateKey(new Date());
    } else if (tabId === 'ledger') {
        renderLedgerTable();
    }
}

function updateDashboardStats() {
    const totalRevenue = sales.reduce((sum, sale) => sum + sale.total, 0);
    const totalCOGS = sales.reduce(
        (sum, sale) => sum + ((sale.unitCost + sale.packagingCost) * sale.qty),
        0,
    );
    const totalOtherExpenses = expenses
        .filter((item) => item.type === 'expense')
        .reduce((sum, item) => sum + item.amount, 0);
    const otherFundsInjected = expenses
        .filter((item) => item.type === 'fund')
        .reduce((sum, item) => sum + item.amount, 0);

    const grandTotalExpenses = totalCOGS + totalOtherExpenses;
    const netProfit = totalRevenue - grandTotalExpenses;
    const ledgerCashBalance = totalRevenue - totalOtherExpenses + otherFundsInjected;

    document.getElementById('stat-revenue').innerText = `Rs. ${money(totalRevenue)}`;
    document.getElementById('stat-expenses').innerText = `Rs. ${money(grandTotalExpenses)}`;
    document.getElementById('stat-ledger-balance').innerText = `Rs. ${money(ledgerCashBalance)}`;

    const profitEl = document.getElementById('stat-profit');
    profitEl.innerText = `Rs. ${money(netProfit)}`;
    profitEl.className = `text-2xl font-bold mt-2 ${netProfit < 0 ? 'text-rose-400' : 'text-emerald-400'}`;

    document.getElementById('ledger-total-in').innerText = `Rs. ${money(totalRevenue + otherFundsInjected)}`;
    document.getElementById('ledger-total-out').innerText = `Rs. ${money(grandTotalExpenses)}`;
    document.getElementById('ledger-position').innerText = `Rs. ${money(ledgerCashBalance)}`;

    const currentStockCount = designs.reduce(
        (sum, design) => sum + Object.values(design.sizes).reduce((a, b) => a + b, 0),
        0,
    );

    updateLowStockAlerts();
    renderSizeDistribution(currentStockCount);
    renderRecentSales();
}

function updateLowStockAlerts() {
    const listDiv = document.getElementById('low-stock-list');
    const alertItems = designs.flatMap((design) => Object.entries(design.sizes)
        .filter(([, qty]) => qty <= 3)
        .map(([size, qty]) => ({ name: design.name, size, qty })));

    if (!alertItems.length) {
        listDiv.innerHTML = '<div class="flex items-center space-x-2 text-emerald-400 text-sm"><i class="fa-solid fa-circle-check"></i><span>All designs have adequate stock levels!</span></div>';
        return;
    }

    listDiv.innerHTML = alertItems.map((item) => {
        const statusColor = item.qty === 0
            ? 'text-rose-400 bg-rose-500/10 border-rose-500/20'
            : 'text-amber-400 bg-amber-500/10 border-amber-500/20';
        return `<div class="flex items-center justify-between p-2.5 rounded-xl border ${statusColor} text-xs">
            <div><span class="font-bold">${escapeHtml(item.name)}</span><span class="block text-slate-400 mt-0.5">Size: ${item.size}</span></div>
            <span class="font-bold px-2 py-0.5 rounded-full bg-black/20">${item.qty === 0 ? 'Out of Stock' : `${item.qty} left`}</span>
        </div>`;
    }).join('');
}

function renderSizeDistribution(totalStock) {
    const container = document.getElementById('size-distribution');
    if (!totalStock) {
        container.innerHTML = '<p class="text-xs text-slate-500 italic">No inventory available.</p>';
        return;
    }

    const totals = { S: 0, M: 0, L: 0, XL: 0, XXL: 0 };
    designs.forEach((design) => Object.keys(totals).forEach((size) => {
        totals[size] += design.sizes[size] || 0;
    }));

    container.innerHTML = Object.entries(totals).map(([size, qty]) => {
        const percentage = Math.round((qty / totalStock) * 100);
        return `<div><div class="flex justify-between text-xs font-semibold text-slate-300 mb-1">
            <span>Size ${size} (${qty} pcs)</span><span>${percentage}%</span></div>
            <div class="w-full bg-slate-950 h-2 rounded-full overflow-hidden"><div class="bg-indigo-500 h-full rounded-full" style="width:${percentage}%"></div></div></div>`;
    }).join('');
}

function startOfWeek(date) {
    const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = copy.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    copy.setDate(copy.getDate() + diff);
    return copy;
}

function buildChartSeries(period) {
    const now = new Date();
    const buckets = [];

    if (period === 'daily') {
        for (let i = 6; i >= 0; i -= 1) {
            const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
            buckets.push({
                key: localDateKey(date),
                label: date.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' }),
                total: 0,
            });
        }
    } else if (period === 'weekly') {
        const currentWeek = startOfWeek(now);
        for (let i = 7; i >= 0; i -= 1) {
            const date = new Date(currentWeek);
            date.setDate(date.getDate() - (i * 7));
            buckets.push({
                key: localDateKey(date),
                label: `Wk ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
                total: 0,
            });
        }
    } else {
        for (let i = 11; i >= 0; i -= 1) {
            const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
            buckets.push({
                key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
                label: date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
                total: 0,
            });
        }
    }

    const bucketMap = new Map(buckets.map((bucket) => [bucket.key, bucket]));
    sales.forEach((sale) => {
        let key = sale.date;
        if (period === 'weekly') key = localDateKey(startOfWeek(parseLocalDate(sale.date)));
        if (period === 'monthly') key = sale.date.slice(0, 7);
        const bucket = bucketMap.get(key);
        if (bucket) bucket.total += sale.total;
    });

    return buckets;
}

function renderSalesChart() {
    const canvas = document.getElementById('salesChart');
    if (!canvas || typeof Chart === 'undefined') return;

    const series = buildChartSeries(chartPeriod);
    const titleMap = {
        daily: 'Daily Sales Revenue - Last 7 Days (LKR)',
        weekly: 'Weekly Sales Revenue - Last 8 Weeks (LKR)',
        monthly: 'Monthly Sales Revenue - Last 12 Months (LKR)',
    };
    document.getElementById('sales-chart-title').innerText = titleMap[chartPeriod];

    salesChartObj?.destroy();
    salesChartObj = new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
            labels: series.map((item) => item.label),
            datasets: [{
                label: 'Net Sales',
                data: series.map((item) => item.total),
                borderColor: '#6366f1',
                backgroundColor: 'rgba(99, 102, 241, 0.1)',
                borderWidth: 3,
                fill: true,
                tension: 0.35,
                pointBackgroundColor: '#818cf8',
                pointBorderColor: '#1e1b4b',
                pointBorderWidth: 2,
                pointRadius: 5,
                pointHoverRadius: 7,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { intersect: false, mode: 'index' },
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: (ctx) => ` Rs. ${money(ctx.parsed.y)}` } },
            },
            scales: {
                x: { grid: { color: 'rgba(148,163,184,0.05)' }, ticks: { color: '#94a3b8' } },
                y: {
                    beginAtZero: true,
                    grid: { color: 'rgba(148,163,184,0.05)' },
                    ticks: { color: '#94a3b8', callback: (value) => `Rs.${Number(value).toLocaleString()}` },
                },
            },
        },
    });
}

document.querySelectorAll('.chart-period-btn').forEach((button) => {
    button.addEventListener('click', () => {
        chartPeriod = button.dataset.period;
        document.querySelectorAll('.chart-period-btn').forEach((item) => {
            const active = item.dataset.period === chartPeriod;
            item.className = active
                ? 'chart-period-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white'
                : 'chart-period-btn px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-white';
        });
        renderSalesChart();
    });
});

function renderStockTable() {
    const tbody = document.getElementById('stock-table-body');
    if (!designs.length) {
        tbody.innerHTML = '<tr><td colspan="8" class="text-center p-8 text-slate-500 italic">No T-shirt collections found. Click "Add New T-Shirt Design" to create one.</td></tr>';
        return;
    }

    tbody.innerHTML = designs.map((design) => {
        const totalStock = Object.values(design.sizes).reduce((a, b) => a + b, 0);
        const sizeBadges = Object.entries(design.sizes).map(([size, qty]) =>
            `<span class="px-1.5 py-0.5 rounded bg-slate-850 border border-slate-700/60 ${qty <= 3 ? 'text-amber-400' : 'text-slate-400'}">${size}: ${qty}</span>`).join('');
        return `<tr class="hover:bg-slate-800/10 transition duration-150">
            <td class="p-4 font-semibold text-white max-w-[180px] truncate">${escapeHtml(design.name)}</td>
            <td class="p-4 text-slate-300"><div class="text-xs text-slate-400">Front: ${escapeHtml(design.front || 'None')}</div>
                <div class="text-indigo-400 font-medium text-xs mt-0.5"><i class="fa-solid fa-print"></i> Back: ${escapeHtml(design.back)}</div></td>
            <td class="p-4 text-right text-slate-400 font-mono">Rs. ${money(design.cost)}</td>
            <td class="p-4 text-right text-amber-500 font-mono">Rs. ${money(design.packaging)}</td>
            <td class="p-4 text-right text-emerald-400 font-bold font-mono">Rs. ${money(design.retail)}</td>
            <td class="p-4"><div class="flex justify-center items-center space-x-1 text-xs font-mono font-bold">${sizeBadges}</div></td>
            <td class="p-4 text-center"><span class="inline-block font-bold px-2.5 py-1 rounded-full text-xs ${totalStock <= 10 ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' : 'bg-slate-800 text-slate-300'}">${totalStock} pcs</span></td>
            <td class="p-4 text-center"><div class="flex items-center justify-center space-x-1">
                <button onclick="editStock('${design.id}')" class="p-2 text-indigo-400 bg-indigo-500/10 hover:bg-indigo-500/20 rounded-lg"><i class="fa-solid fa-pencil"></i></button>
                <button onclick="deleteStock('${design.id}')" class="p-2 text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 rounded-lg"><i class="fa-solid fa-trash-can"></i></button>
            </div></td></tr>`;
    }).join('');
}

function filterStock() {
    const query = document.getElementById('search-stock').value.toLowerCase();
    document.querySelectorAll('#stock-table-body tr').forEach((row) => row.classList.toggle('hidden', !row.innerText.toLowerCase().includes(query)));
}

function openAddStockModal() {
    document.getElementById('modal-title').innerText = 'Add New T-Shirt Design';
    document.getElementById('stock-form').reset();
    document.getElementById('stock-id').value = '';
    ['s', 'm', 'l', 'xl', 'xxl'].forEach((size) => { document.getElementById(`qty-${size}`).value = 0; });
    document.getElementById('stock-modal').classList.remove('hidden');
}

function closeStockModal() {
    document.getElementById('stock-modal').classList.add('hidden');
}

async function handleSaveStock(event) {
    event.preventDefault();
    const id = document.getElementById('stock-id').value;
    const payload = {
        name: document.getElementById('stock-name').value.trim(),
        front_print: document.getElementById('stock-front').value.trim(),
        back_print: document.getElementById('stock-back').value.trim(),
        unit_cost: Number(document.getElementById('stock-cost').value),
        packaging_cost: Number(document.getElementById('stock-packaging').value || 0),
        retail_price: Number(document.getElementById('stock-retail').value),
        sizes: {
            S: Number(document.getElementById('qty-s').value || 0),
            M: Number(document.getElementById('qty-m').value || 0),
            L: Number(document.getElementById('qty-l').value || 0),
            XL: Number(document.getElementById('qty-xl').value || 0),
            XXL: Number(document.getElementById('qty-xxl').value || 0),
        },
    };

    const result = id
        ? await supabase.from('designs').update(payload).eq('id', id)
        : await supabase.from('designs').insert(payload);

    if (result.error) {
        notify('Unable to Save', result.error.message, 'error');
        return;
    }

    closeStockModal();
    await loadAllData({ silent: true });
    notify(id ? 'Stock Updated' : 'Design Created', `${payload.name} was saved successfully.`, 'success');
}

function editStock(id) {
    const design = designs.find((item) => item.id === id);
    if (!design) return;
    document.getElementById('modal-title').innerText = 'Edit Collection Stock';
    document.getElementById('stock-id').value = design.id;
    document.getElementById('stock-name').value = design.name;
    document.getElementById('stock-front').value = design.front;
    document.getElementById('stock-back').value = design.back;
    document.getElementById('stock-cost').value = design.cost;
    document.getElementById('stock-packaging').value = design.packaging;
    document.getElementById('stock-retail').value = design.retail;
    Object.entries(design.sizes).forEach(([size, qty]) => { document.getElementById(`qty-${size.toLowerCase()}`).value = qty; });
    document.getElementById('stock-modal').classList.remove('hidden');
}

async function deleteStock(id) {
    const design = designs.find((item) => item.id === id);
    if (!design) return;
    if (!await customConfirm('Delete Design?', `Delete "${design.name}"? Designs linked to sales history cannot be deleted.`)) return;

    const { error } = await supabase.from('designs').delete().eq('id', id);
    if (error) {
        notify('Delete Blocked', 'This design may have sales history. Keep it for accurate reports.', 'error');
        return;
    }
    await loadAllData({ silent: true });
    notify('Item Deleted', 'T-shirt collection was removed.', 'info');
}

function populateSaleFormDesignDropdown() {
    const dropdown = document.getElementById('sale-design-select');
    dropdown.innerHTML = '<option value="">-- Choose Design Collection --</option>' + designs
        .map((design) => `<option value="${design.id}">${escapeHtml(design.name)} (Back: ${escapeHtml(design.back)})</option>`).join('');
    document.getElementById('sale-preview-info').classList.add('hidden');
    document.getElementById('sale-size-select').innerHTML = '<option value="">-- Select Size --</option>';
    document.getElementById('sale-qty').value = '';
    document.getElementById('sale-discount').value = 0;
    document.getElementById('sale-actual-price').value = '';
    document.getElementById('sale-total-display').innerText = 'Rs. 0.00';
    document.getElementById('available-stock-lbl').innerText = '';
}

function updateSaleSizeOptions() {
    const design = designs.find((item) => item.id === document.getElementById('sale-design-select').value);
    const sizeSelect = document.getElementById('sale-size-select');
    sizeSelect.innerHTML = '<option value="">-- Select Size --</option>';
    if (!design) {
        document.getElementById('sale-preview-info').classList.add('hidden');
        return;
    }

    document.getElementById('preview-front').innerText = design.front || 'None';
    document.getElementById('preview-back').innerText = design.back;
    document.getElementById('preview-cost').innerText = `Rs. ${money(design.cost + design.packaging)}`;
    document.getElementById('preview-retail').innerText = `Rs. ${money(design.retail)}`;
    document.getElementById('sale-preview-info').classList.remove('hidden');
    document.getElementById('sale-actual-price').value = design.retail;
    sizeSelect.innerHTML += Object.entries(design.sizes).map(([size, qty]) =>
        `<option value="${size}" ${qty === 0 ? 'disabled' : ''}>Size ${size}${qty === 0 ? ' (Sold Out)' : ` (${qty} left)`}</option>`).join('');
    calculateSaleTotal();
}

function checkAvailableStock() {
    const design = designs.find((item) => item.id === document.getElementById('sale-design-select').value);
    const size = document.getElementById('sale-size-select').value;
    const stockQty = design?.sizes?.[size] || 0;
    document.getElementById('available-stock-lbl').innerText = design && size ? `Available Stock: ${stockQty} pcs` : '';
    document.getElementById('sale-qty').max = stockQty;
    document.getElementById('sale-qty').placeholder = size ? `Max ${stockQty}` : '';
}

function calculateSaleTotal() {
    const qty = Number(document.getElementById('sale-qty').value || 0);
    const price = Number(document.getElementById('sale-actual-price').value || 0);
    const discount = Number(document.getElementById('sale-discount').value || 0);
    document.getElementById('sale-total-display').innerText = `Rs. ${money(Math.max(0, (qty * price) - discount))}`;
}

async function handleNewSale(event) {
    event.preventDefault();
    const designId = document.getElementById('sale-design-select').value;
    const size = document.getElementById('sale-size-select').value;
    const qty = Number(document.getElementById('sale-qty').value);
    const unitPrice = Number(document.getElementById('sale-actual-price').value);
    const discount = Number(document.getElementById('sale-discount').value || 0);
    const saleDate = document.getElementById('sale-date').value;

    const { error } = await supabase.rpc('record_sale', {
        p_design_id: designId,
        p_size: size,
        p_qty: qty,
        p_unit_price: unitPrice,
        p_discount: discount,
        p_sale_date: saleDate,
    });

    if (error) {
        notify('Sale Not Recorded', error.message, 'error');
        return;
    }

    await loadAllData({ silent: true });
    notify('Sale Recorded', `Recorded ${qty} x size ${size}. Stock was updated atomically.`, 'success');
    switchTab('dashboard');
}

function renderRecentSales() {
    const tbody = document.getElementById('recent-sales-tbody');
    const recentSales = sales.slice(0, 5);
    if (!recentSales.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center py-6 text-slate-500 italic">No sale records available. Log your first sale!</td></tr>';
        return;
    }

    tbody.innerHTML = recentSales.map((sale) => `<tr class="hover:bg-slate-800/10 transition">
        <td class="py-3 text-slate-400 font-medium">${parseLocalDate(sale.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</td>
        <td class="py-3 font-semibold text-slate-200">${escapeHtml(sale.designName)}</td>
        <td class="py-3 text-slate-400"><span class="text-indigo-400">${escapeHtml(sale.backPrint)}</span></td>
        <td class="py-3 text-center text-slate-300 font-bold">${sale.qty} / ${sale.size}</td>
        <td class="py-3 text-right text-rose-400 font-mono">Rs. ${money(sale.discount)}</td>
        <td class="py-3 text-right font-semibold text-emerald-400 font-mono">Rs. ${money(sale.total)}</td>
        <td class="py-3 text-right"><button onclick="refundSale('${sale.id}')" class="p-1.5 text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 rounded-md text-xs"><i class="fa-solid fa-rotate-left"></i> Refund</button></td>
    </tr>`).join('');
}

async function refundSale(id) {
    const sale = sales.find((item) => item.id === id);
    if (!sale) return;
    if (!await customConfirm('Refund Sale?', `Refund this sale and restore ${sale.qty} units to "${sale.designName}"?`)) return;

    const { error } = await supabase.rpc('refund_sale', { p_sale_id: id });
    if (error) {
        notify('Refund Failed', error.message, 'error');
        return;
    }
    await loadAllData({ silent: true });
    notify('Sale Refunded', 'Transaction removed and stock restored atomically.', 'info');
}

function openExpenseModal(type) {
    document.getElementById('expense-form').reset();
    document.getElementById('expense-tx-type').value = type;
    document.getElementById('expense-date').value = localDateKey(new Date());
    const title = document.getElementById('expense-modal-title');
    const button = document.getElementById('expense-submit-btn');
    if (type === 'expense') {
        title.innerText = 'Log Other Operational Expense';
        button.innerText = 'Record Expense Outflow';
        button.className = 'py-2 px-4 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold rounded-xl transition shadow-lg shadow-rose-600/20';
        document.getElementById('expense-category').value = 'Packaging & Accessories';
    } else {
        title.innerText = 'Inject Capital / Other Funds';
        button.innerText = 'Record Capital Inflow';
        button.className = 'py-2 px-4 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-xl transition shadow-lg shadow-emerald-600/20';
        document.getElementById('expense-category').value = 'Capital Injection';
    }
    document.getElementById('expense-modal').classList.remove('hidden');
}

function closeExpenseModal() {
    document.getElementById('expense-modal').classList.add('hidden');
}

async function handleSaveExpense(event) {
    event.preventDefault();
    const payload = {
        type: document.getElementById('expense-tx-type').value,
        description: document.getElementById('expense-desc').value.trim(),
        category: document.getElementById('expense-category').value,
        transaction_date: document.getElementById('expense-date').value,
        amount: Number(document.getElementById('expense-amount').value),
    };
    const { error } = await supabase.from('transactions').insert(payload);
    if (error) {
        notify('Unable to Save', error.message, 'error');
        return;
    }
    closeExpenseModal();
    await loadAllData({ silent: true });
    notify(payload.type === 'expense' ? 'Expense Logged' : 'Funds Injected', `Rs. ${money(payload.amount)} was recorded.`, 'success');
    switchTab('ledger');
}

async function deleteExpense(id) {
    const item = expenses.find((tx) => tx.id === id);
    if (!item || !await customConfirm('Remove Log Entry?', `Delete this Rs. ${money(item.amount)} ledger entry?`)) return;
    const { error } = await supabase.from('transactions').delete().eq('id', id);
    if (error) {
        notify('Delete Failed', error.message, 'error');
        return;
    }
    await loadAllData({ silent: true });
    notify('Entry Removed', 'Transaction was deleted.', 'info');
}

function renderLedgerTable() {
    const tbody = document.getElementById('ledger-table-body');
    const ledger = [
        ...sales.map((sale) => ({
            id: sale.id, date: sale.date, createdAt: sale.createdAt, originType: 'sale', type: 'Inflow',
            badge: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
            desc: `Sale: ${sale.qty}x ${sale.size} ${sale.designName}`, category: 'Sales Income', inflow: sale.total, outflow: 0,
        })),
        ...expenses.map((item) => ({
            id: item.id, date: item.date, createdAt: item.createdAt, originType: item.type,
            type: item.type === 'expense' ? 'Outflow' : 'Inflow',
            badge: item.type === 'expense'
                ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                : 'bg-blue-500/10 text-blue-400 border border-blue-500/20',
            desc: item.description, category: item.category,
            inflow: item.type === 'fund' ? item.amount : 0,
            outflow: item.type === 'expense' ? item.amount : 0,
        })),
    ];

    ledger.sort((a, b) => parseLocalDate(a.date) - parseLocalDate(b.date) || new Date(a.createdAt) - new Date(b.createdAt));
    let balance = 0;
    ledger.forEach((item) => { balance += item.inflow - item.outflow; item.runningBalance = balance; });
    ledger.reverse();

    if (!ledger.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center py-8 text-slate-500 italic">No ledger transactions yet.</td></tr>';
        return;
    }

    tbody.innerHTML = ledger.map((item) => {
        const action = item.originType === 'sale'
            ? '<span class="text-slate-600 text-xs italic">Refund in Dashboard</span>'
            : `<button onclick="deleteExpense('${item.id}')" class="p-1 text-slate-400 hover:text-rose-400"><i class="fa-solid fa-trash-can"></i></button>`;
        return `<tr class="hover:bg-slate-800/20 border-b border-slate-850/80 transition">
            <td class="p-4 text-slate-400">${parseLocalDate(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</td>
            <td class="p-4"><span class="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold ${item.badge}">${item.type}</span></td>
            <td class="p-4"><div class="font-bold text-slate-200">${escapeHtml(item.desc)}</div><div class="text-xs text-slate-500 mt-0.5">${escapeHtml(item.category)}</div></td>
            <td class="p-4 text-right text-emerald-400 font-bold">${item.inflow ? `+ Rs. ${money(item.inflow)}` : '-'}</td>
            <td class="p-4 text-right text-rose-400 font-bold">${item.outflow ? `- Rs. ${money(item.outflow)}` : '-'}</td>
            <td class="p-4 text-right font-extrabold ${item.runningBalance < 0 ? 'text-rose-400' : 'text-slate-300'}">Rs. ${money(item.runningBalance)}</td>
            <td class="p-4 text-center">${action}</td></tr>`;
    }).join('');
}

function filterLedger() {
    const query = document.getElementById('search-ledger').value.toLowerCase();
    document.querySelectorAll('#ledger-table-body tr').forEach((row) => row.classList.toggle('hidden', !row.innerText.toLowerCase().includes(query)));
}

async function showAuthenticatedApp(session) {
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('auth-email').textContent = session.user.email || '';
    document.getElementById('auth-email').classList.remove('hidden');
    document.getElementById('logout-btn').classList.remove('hidden');
    await loadAllData();
    subscribeToRealtime();
}

function showLogin() {
    document.getElementById('auth-screen').classList.remove('hidden');
    document.getElementById('auth-email').classList.add('hidden');
    document.getElementById('logout-btn').classList.add('hidden');
    if (realtimeChannel) {
        supabase.removeChannel(realtimeChannel);
        realtimeChannel = null;
    }
}

document.getElementById('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = document.getElementById('login-btn');
    const errorEl = document.getElementById('login-error');

    if (!supabase) {
        errorEl.textContent = 'Supabase environment variables are missing. Check .env or Netlify environment variables.';
        errorEl.classList.remove('hidden');
        return;
    }

    button.disabled = true;
    button.textContent = 'Signing in...';
    errorEl.classList.add('hidden');

    const { error } = await supabase.auth.signInWithPassword({
        email: document.getElementById('login-email').value.trim(),
        password: document.getElementById('login-password').value,
    });

    if (error) {
        errorEl.textContent = error.message;
        errorEl.classList.remove('hidden');
    }
    button.disabled = false;
    button.textContent = 'Sign in';
});

document.getElementById('logout-btn').addEventListener('click', async () => {
    if (supabase) await supabase.auth.signOut();
});

Object.assign(window, {
    switchTab,
    filterStock,
    openAddStockModal,
    closeStockModal,
    handleSaveStock,
    editStock,
    deleteStock,
    populateSaleFormDesignDropdown,
    updateSaleSizeOptions,
    checkAvailableStock,
    calculateSaleTotal,
    handleNewSale,
    refundSale,
    openExpenseModal,
    closeExpenseModal,
    handleSaveExpense,
    deleteExpense,
    filterLedger,
});

async function initializeApp() {
    if (!supabase) {
        const errorEl = document.getElementById('login-error');
        errorEl.textContent = 'Supabase environment variables are missing. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.';
        errorEl.classList.remove('hidden');
        document.getElementById('login-btn').disabled = true;
        setSyncStatus('Configuration required', 'offline');
        return;
    }

    supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_IN' && session) showAuthenticatedApp(session);
        if (event === 'SIGNED_OUT') showLogin();
    });

    const { data: { session } } = await supabase.auth.getSession();
    if (session) await showAuthenticatedApp(session);
    else showLogin();
}

initializeApp();
