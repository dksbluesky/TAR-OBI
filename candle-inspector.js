(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.TarObiCandleInspector = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function targets(count, left, step, top, bottom) {
        return Array.from({ length: count }, (_, index) =>
            `<rect data-candle-index="${index}" x="${left + step * index}" y="${top}" width="${step}" height="${bottom - top}" fill="transparent" pointer-events="all" style="cursor:crosshair"/>`
        ).join('');
    }

    function bind(svg, readout, bars, { seriesKey = '', describe, empty = '等待 K 線資料。' } = {}) {
        if (!svg || !readout) return;
        const previousStart = readout.dataset?.series === seriesKey ? readout.dataset.start : null;
        if (!bars.length) {
            readout.textContent = empty;
            if (readout.dataset) { delete readout.dataset.start; delete readout.dataset.series; }
            svg.onpointermove = svg.onpointerdown = svg.onclick = svg.onkeydown = null;
            return;
        }
        let selectedIndex = -1;
        let selectedTarget = null;
        const select = index => {
            if (!Number.isInteger(index) || index < 0 || index >= bars.length) return;
            if (selectedTarget) selectedTarget.setAttribute('fill', 'transparent');
            selectedTarget = svg.querySelector?.(`[data-candle-index="${index}"]`) || null;
            if (selectedTarget) selectedTarget.setAttribute('fill', '#dbeafe80');
            selectedIndex = index;
            readout.textContent = describe(bars[index]);
            if (readout.dataset) {
                readout.dataset.start = String(bars[index].start);
                readout.dataset.series = seriesKey;
            }
        };
        const selectTarget = event => {
            const target = event.target?.closest?.('[data-candle-index]');
            if (!target || (svg.contains && !svg.contains(target))) return;
            select(Number(target.getAttribute('data-candle-index')));
        };
        svg.onpointermove = selectTarget;
        svg.onpointerdown = selectTarget;
        svg.onclick = selectTarget;
        svg.onkeydown = event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            select(Math.max(0, Math.min(bars.length - 1, selectedIndex + (event.key === 'ArrowRight' ? 1 : -1))));
        };
        const preservedIndex = bars.findIndex(bar => String(bar.start) === previousStart);
        select(preservedIndex >= 0 ? preservedIndex : bars.length - 1);
    }

    return Object.freeze({ targets, bind });
});
