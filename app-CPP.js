import { supabase, guardarCotizacionCloud, sincronizarDesdeCloud } from './supabase-config-CPP.js';

const db = new Dexie('CalculadoraPegaDB');
db.version(8).stores({
  cotizaciones: '++id, nroCotizacion, cliente, proyecto, material, totalUSD, totalBsEUR, fecha',
  catalogos: '++id, tipo, valor'
});
window.db = db;

let tasaUSD_BCV = 36.50;
let tasaEUR_BCV = 39.80;
let siguienteCotizacionCodigo = 'COTZ-000001';

function parsearFloatVE(valor) {
  if (!valor) return 0;
  let str = String(valor).replace(/\$/g, '').trim();
  if (str.includes(',') && str.includes('.')) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  }
  return parseFloat(str) || 0;
}

function formatearNumeroVE(valor, decimales = 2) {
  const num = Number(valor) || 0;
  return num.toLocaleString('es-VE', {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales
  });
}

async function obtenerSiguienteNumeroCotizacion() {
  try {
    const registrosCloud = await sincronizarDesdeCloud();
    let proximoId = 1;
    if (registrosCloud && registrosCloud.length > 0) {
      proximoId = registrosCloud.length + 1;
    } else {
      const ultimoLocal = await db.cotizaciones.orderBy('id').last();
      if (ultimoLocal && ultimoLocal.id) proximoId = ultimoLocal.id + 1;
    }
    siguienteCotizacionCodigo = `COTZ-${String(proximoId).padStart(6, '0')}`;
  } catch (err) {
    siguienteCotizacionCodigo = `COTZ-${Math.floor(100000 + Math.random() * 900000)}`;
  }

  const elDisplay = document.getElementById('numero-cotizacion-display');
  if (elDisplay) elDisplay.textContent = siguienteCotizacionCodigo;
  return siguienteCotizacionCodigo;
}

function inicializarTema() {
  const themeToggleBtn = document.getElementById('btn-theme-toggle');
  const savedTheme = localStorage.getItem('theme_preference');
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = savedTheme ? savedTheme === 'dark' : prefersDark;

  if (isDark) document.documentElement.classList.add('dark');
  else document.documentElement.classList.remove('dark');

  actualizarIconoTema(isDark);

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      const darkActive = document.documentElement.classList.toggle('dark');
      localStorage.setItem('theme_preference', darkActive ? 'dark' : 'light');
      actualizarIconoTema(darkActive);
    });
  }
}

function actualizarIconoTema(isDark) {
  const themeIcon = document.getElementById('theme-icon');
  if (!themeIcon) return;
  themeIcon.setAttribute('data-lucide', isDark ? 'sun' : 'moon');
  if (window.lucide) lucide.createIcons();
}

async function actualizarTasasBCV() {
  try {
    const [resUSD, resEUR] = await Promise.all([
      fetch('https://ve.dolarapi.com/v1/dolares/oficial'),
      fetch('https://ve.dolarapi.com/v1/euros/oficial')
    ]);

    if (resUSD.ok) {
      const dataUSD = await resUSD.json();
      if (dataUSD && dataUSD.promedio) tasaUSD_BCV = parseFloat(dataUSD.promedio);
    }
    if (resEUR.ok) {
      const dataEUR = await resEUR.json();
      if (dataEUR && dataEUR.promedio) tasaEUR_BCV = parseFloat(dataEUR.promedio);
    }
  } catch (err) {
    console.warn('Usando valores de tasa por defecto / offline:', err);
  }

  const elUSD = document.getElementById('tasa-bcv-usd');
  const elEUR = document.getElementById('tasa-bcv-eur');
  if (elUSD) elUSD.textContent = `$: ${formatearNumeroVE(tasaUSD_BCV, 2)}`;
  if (elEUR) elEUR.textContent = `€: ${formatearNumeroVE(tasaEUR_BCV, 2)}`;

  const elVar = document.getElementById('variacion-usd-eur');
  if (elVar && tasaUSD_BCV > 0) {
    const brechaEUR = ((tasaEUR_BCV - tasaUSD_BCV) / tasaUSD_BCV) * 100;
    if (brechaEUR >= 0) {
      elVar.className = "font-bold text-emerald-400 flex items-center gap-0.5";
      elVar.innerHTML = `▲ +${formatearNumeroVE(brechaEUR, 2)}%`;
    } else {
      elVar.className = "font-bold text-rose-400 flex items-center gap-0.5";
      elVar.innerHTML = `▼ ${formatearNumeroVE(brechaEUR, 2)}%`;
    }
  }

  calcularCotizacion();
}

function calcularCotizacion() {
  const anchoMat = parsearFloatVE(document.getElementById('anchoMaterial')?.value);
  const altoMat = parsearFloatVE(document.getElementById('altoMaterial')?.value);
  
  const selectPlotter = document.getElementById('anchoPlotter-select');
  const inputPlotter = document.getElementById('anchoPlotter-input');
  let anchoPlotter = 0;
  if (selectPlotter && !selectPlotter.classList.contains('hidden')) {
    anchoPlotter = parsearFloatVE(selectPlotter.value);
  } else if (inputPlotter && !inputPlotter.classList.contains('hidden')) {
    anchoPlotter = parsearFloatVE(inputPlotter.value);
  }

  // Precios individuales y sumatoria Precio Total M2
  const p1 = parsearFloatVE(document.getElementById('precio1')?.value);
  const p2 = parsearFloatVE(document.getElementById('precio2')?.value);
  const pOtros = parsearFloatVE(document.getElementById('precioOtros')?.value);
  
  const precioTotalM2 = p1 + p2 + pOtros;

  const displayTotalM2 = document.getElementById('display-precio-total-m2');
  if (displayTotalM2) {
    displayTotalM2.textContent = `$ ${formatearNumeroVE(precioTotalM2, 2)}`;
  }

  let tirasTeoricas = 0;
  let piezasPorTira = 0;
  let metrosLineales = 0;
  let areaM2 = 0;

  if (anchoPlotter > 0 && anchoMat > 0) {
    tirasTeoricas = anchoMat / anchoPlotter;
    piezasPorTira = Math.ceil(tirasTeoricas);
  }

  if (piezasPorTira > 0 && altoMat > 0) {
    metrosLineales = piezasPorTira * altoMat;
  }

  if (anchoPlotter > 0 && altoMat > 0 && piezasPorTira > 0) {
    areaM2 = (altoMat * anchoPlotter) * piezasPorTira;
  }

  // Presupuesto Total a Autorizar basado en la sumatoria de precios m2
  const totalUSD = areaM2 * precioTotalM2;
  const totalBsUSD = totalUSD * tasaUSD_BCV;
  const totalBsEUR = totalUSD * tasaEUR_BCV;

  const elAreaM2 = document.getElementById('res-metros-cuadrados');
  if (elAreaM2) elAreaM2.textContent = `${formatearNumeroVE(areaM2, 2)} m²`;

  document.getElementById('res-tiras-teoricas').textContent = formatearNumeroVE(tirasTeoricas, 2);
  document.getElementById('res-piezas-tiras').textContent = piezasPorTira;
  document.getElementById('res-precio-usd').textContent = `$ ${formatearNumeroVE(totalUSD, 2)}`;
  document.getElementById('res-precio-bs-usd').textContent = `Bs. ${formatearNumeroVE(totalBsUSD, 2)}`;
  document.getElementById('res-precio-bs-eur').textContent = `Bs. ${formatearNumeroVE(totalBsEUR, 2)}`;

  return {
    anchoMat, altoMat, anchoPlotter, costoMaterial: precioTotalM2, areaM2,
    p1, p2, pOtros, precioTotalM2,
    tirasTeoricas, piezasPorTira, metrosLineales, totalUSD, totalBsUSD, totalBsEUR,
    tasaUSD: tasaUSD_BCV, tasaEUR: tasaEUR_BCV
  };
}

async function cargarCatalogosSelects() {
  const campos = ['cliente', 'proyecto', 'material1', 'material2', 'otros'];
  for (const campo of campos) {
    const selectEl = document.getElementById(`${campo}-select`);
    if (!selectEl) continue;

    const tipoCatalogo = campo.startsWith('material') ? 'material' : campo;
    const items = await db.catalogos.where('tipo').equals(tipoCatalogo).toArray();
    
    let defaultHtml = `<option value="">-- Seleccionar --</option>`;
    if (campo === 'otros') {
      defaultHtml = `
        <option value="">-- Seleccionar Opción --</option>
        <option value="Transporte">Transporte</option>
        <option value="Viáticos">Viáticos</option>
        <option value="__NUEVO__">+ Agregar nuevo dato...</option>
      `;
    } else {
      defaultHtml = `
        <option value="">-- Seleccionar --</option>
        <option value="__NUEVO__">+ Agregar nuevo...</option>
      `;
    }

    selectEl.innerHTML = defaultHtml;

    items.forEach(item => {
      const opt = document.createElement('option');
      opt.value = item.valor;
      opt.textContent = item.valor;
      selectEl.appendChild(opt);
    });
  }
}

function configurarSelectorDinamico(campo) {
  const selectEl = document.getElementById(`${campo}-select`);
  const inputEl = document.getElementById(`${campo}-input`);
  const btnCancel = document.getElementById(`btn-cancel-${campo}`);

  if (!selectEl || !inputEl || !btnCancel) return;

  selectEl.addEventListener('change', (e) => {
    if (e.target.value === '__NUEVO__') {
      selectEl.classList.add('hidden');
      inputEl.classList.remove('hidden');
      btnCancel.classList.remove('hidden');
      inputEl.focus();
    } else {
      calcularCotizacion();
    }
  });

  btnCancel.addEventListener('click', () => {
    inputEl.value = '';
    inputEl.classList.add('hidden');
    btnCancel.classList.add('hidden');
    selectEl.classList.remove('hidden');
    selectEl.value = '';
    calcularCotizacion();
  });

  inputEl.addEventListener('input', calcularCotizacion);
}

async function obtenerValorCampoYGuardar(campo) {
  const selectEl = document.getElementById(`${campo}-select`);
  const inputEl = document.getElementById(`${campo}-input`);

  let valor = '';
  if (selectEl && !selectEl.classList.contains('hidden')) {
    valor = selectEl.value;
  } else if (inputEl && !inputEl.classList.contains('hidden')) {
    valor = inputEl.value.trim();
  }

  const tipoCat = campo.startsWith('material') ? 'material' : campo;

  if (valor && valor !== '__NUEVO__' && campo !== 'anchoPlotter') {
    const existe = await db.catalogos.where({ tipo: tipoCat, valor: valor }).first();
    if (!existe) {
      await db.catalogos.add({ tipo: tipoCat, valor: valor });
      await cargarCatalogosSelects();
    }
  }

  return valor || 'N/A';
}

async function renderizarTablaRegistros(filtro = '') {
  const tbody = document.getElementById('tabla-registros-body');
  if (!tbody) return;

  const registrosCloud = await sincronizarDesdeCloud();
  let registros = registrosCloud.length > 0 ? registrosCloud : await db.cotizaciones.orderBy('id').reverse().toArray();

  if (filtro) {
    const term = filtro.toLowerCase();
    registros = registros.filter(r => {
      const codigoCotizacion = (r.nro_cotizacion || r.nroCotizacion || `COTZ-${String(r.id || 0).padStart(6, '0')}`).toLowerCase();
      const clienteNombre = (r.cliente || '').toLowerCase();
      return codigoCotizacion.includes(term) || clienteNombre.includes(term);
    });
  }

  if (registros.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" class="text-center py-6 text-slate-400 italic">No hay cotizaciones registradas que coincidan con la búsqueda.</td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = registros.map(r => {
    const fechaFormatted = r.fecha ? new Date(r.fecha).toLocaleString('es-VE', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true
    }) : 'N/A';

    const codigoCotizacion = r.nro_cotizacion || r.nroCotizacion || `COTZ-${String(r.id || 0).padStart(6, '0')}`;
    const tasaUsdVal = formatearNumeroVE(r.tasa_usd || r.tasaUSD || 0, 2);
    const tasaEurVal = formatearNumeroVE(r.tasa_eur || r.tasaEUR || 0, 2);
    const registroId = r.id || r.nro_cotizacion || r.nroCotizacion;

    return `
      <tr class="hover:bg-indigo-50/50 dark:hover:bg-slate-700/40 transition-colors">
        <td class="p-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
          <span class="font-bold text-indigo-600 dark:text-indigo-400 block">${codigoCotizacion}</span>
          <span>${fechaFormatted}</span>
        </td>
        <td class="p-2.5 font-medium text-slate-800 dark:text-slate-200">${r.cliente || 'Consumidor Final'}</td>
        <td class="p-2.5 text-slate-600 dark:text-slate-300">${r.proyecto || 'General'}</td>
        <td class="p-2.5 text-indigo-600 dark:text-indigo-300">${r.material || r.material1 || 'N/A'}</td>
        <td class="p-2.5 text-right font-mono">$ ${formatearNumeroVE(r.costo_material || r.costoMaterial || 0, 2)}</td>
        <td class="p-2.5 text-center font-bold text-indigo-600 dark:text-indigo-400">${r.piezas_por_tira || r.piezasPorTira || 0}</td>
        <td class="p-2.5 text-right font-bold text-slate-800 dark:text-slate-100">$ ${formatearNumeroVE(r.total_usd || r.totalUSD || 0, 2)}</td>
        <td class="p-2.5 text-right font-bold text-sky-600 dark:text-sky-400">Bs. ${formatearNumeroVE(r.total_bs_eur || r.totalBsEUR || 0, 2)}</td>
        <td class="p-2.5 text-center font-mono text-[11px] text-slate-400 whitespace-nowrap">
          <span class="text-emerald-400">$ ${tasaUsdVal}</span><br>
          <span class="text-indigo-400">€ ${tasaEurVal}</span>
        </td>
        <td class="p-2.5 text-center whitespace-nowrap">
          <div class="flex items-center justify-center gap-1.5">
            <button type="button" onclick="window.editarRegistro('${registroId}')" title="Editar Registro" class="p-1.5 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-500 rounded-lg transition">
              <i data-lucide="edit-3" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" onclick="window.eliminarRegistro('${registroId}')" title="Eliminar Registro" class="p-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 rounded-lg transition">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  if (window.lucide) lucide.createIcons();
}

window.editarRegistro = async function(id) {
  try {
    const registrosCloud = await sincronizarDesdeCloud();
    let reg = registrosCloud.find(item => String(item.id) === String(id) || String(item.nro_cotizacion) === String(id) || String(item.nroCotizacion) === String(id));
    
    if (!reg) {
      reg = await db.cotizaciones.where('id').equals(Number(id)).first() || await db.cotizaciones.where('nroCotizacion').equals(String(id)).first();
    }

    if (!reg) {
      alert('⚠️ No se encontró el registro para editar.');
      return;
    }

    document.getElementById('edit-id').value = reg.id || id;
    document.getElementById('numero-cotizacion-display').textContent = reg.nro_cotizacion || reg.nroCotizacion;
    document.getElementById('form-titulo-legend').textContent = `Editando Cotización: ${reg.nro_cotizacion || reg.nroCotizacion}`;
    document.getElementById('btn-submit-form').innerHTML = '<i data-lucide="refresh-cw" class="w-5 h-5"></i> Actualizar Cotización';

    const clienteSel = document.getElementById('cliente-select');
    if (clienteSel) clienteSel.value = reg.cliente || '';

    const proyectoSel = document.getElementById('proyecto-select');
    if (proyectoSel) proyectoSel.value = reg.proyecto || '';

    const mat1Sel = document.getElementById('material1-select');
    if (mat1Sel) mat1Sel.value = reg.material1 || reg.material || '';

    const mat2Sel = document.getElementById('material2-select');
    if (mat2Sel) mat2Sel.value = reg.material2 || '';

    const otrosSel = document.getElementById('otros-select');
    if (otrosSel) otrosSel.value = reg.otros || '';

    document.getElementById('precio1').value = formatearNumeroVE(reg.precio1 || 0, 2);
    document.getElementById('precio2').value = formatearNumeroVE(reg.precio2 || 0, 2);
    document.getElementById('precioOtros').value = formatearNumeroVE(reg.precioOtros || 0, 2);

    document.getElementById('anchoMaterial').value = formatearNumeroVE(reg.ancho_material || reg.anchoMaterial || 0, 2);
    document.getElementById('altoMaterial').value = formatearNumeroVE(reg.alto_material || reg.altoMaterial || 0, 2);
    
    const plotterSel = document.getElementById('anchoPlotter-select');
    if (plotterSel) plotterSel.value = String(reg.ancho_plotter || reg.anchoPlotter || 1.37);

    calcularCotizacion();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (window.lucide) lucide.createIcons();
  } catch (err) {
    console.error('Error al cargar registro para edición:', err);
  }
};

window.eliminarRegistro = async function(id) {
  if (!confirm(`¿Estás seguro de eliminar este registro de la Base de Datos?`)) return;

  try {
    await supabase.from('cotizaciones').delete().eq('id', id);
    await db.cotizaciones.where('id').equals(Number(id)).delete();
    await renderizarTablaRegistros();
    alert('✅ Registro eliminado correctamente.');
  } catch (err) {
    console.error('Error al eliminar registro:', err);
    alert('⚠️ Ocurrió un error al eliminar el registro.');
  }
};

async function descargarCotizacionExcel() {
  if (typeof ExcelJS === 'undefined') {
    alert('⚠️ La librería ExcelJS no está cargada correctamente.');
    return;
  }

  const res = calcularCotizacion();

  const clienteVal = await obtenerValorCampoYGuardar('cliente');
  const proyectoVal = await obtenerValorCampoYGuardar('proyecto');
  const material1Val = await obtenerValorCampoYGuardar('material1');

  const nroCotizacion = siguienteCotizacionCodigo;
  const fechaActual = new Date().toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: 'numeric' });

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Cotización Oficial');

  worksheet.views = [{ showGridLines: true }];
  worksheet.columns = [{ width: 32 }, { width: 22 }, { width: 18 }, { width: 24 }, { width: 25 }];

  const primaryHeaderFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '1E1B4B' } };
  const sectionFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'EEF2FF' } };
  const resultHeaderFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '0F172A' } };
  const greenTotalFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '059669' } };

  worksheet.mergeCells('A1:E1');
  worksheet.getCell('A1').value = 'COTIZACIÓN DE SERVICIOS - IMPRESIÓN Y PLOTTER';
  worksheet.getCell('A1').font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FFFFFF' } };
  worksheet.getCell('A1').fill = primaryHeaderFill;
  worksheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(1).height = 32;

  worksheet.mergeCells('A2:C2');
  worksheet.getCell('A2').value = `N° de Cotización: ${nroCotizacion}`;
  worksheet.getCell('A2').font = { name: 'Arial', size: 11, bold: true, color: { argb: '4338CA' } };

  worksheet.mergeCells('D2:E2');
  worksheet.getCell('D2').value = `Emisión: ${fechaActual}`;
  worksheet.getCell('D2').font = { name: 'Arial', size: 10, italic: true, color: { argb: '475569' } };
  worksheet.getCell('D2').alignment = { horizontal: 'right' };

  worksheet.addRow([]);
  worksheet.mergeCells('A4:E4');
  worksheet.getCell('A4').value = '📋 INFORMACIÓN DEL CLIENTE Y PROYECTO';
  worksheet.getCell('A4').font = { name: 'Arial', size: 10, bold: true, color: { argb: '1E1B4B' } };
  worksheet.getCell('A4').fill = sectionFill;

  worksheet.getRow(5).values = ['Cliente', clienteVal, '', 'Proyecto', proyectoVal];
  worksheet.getRow(6).values = ['Material Nro 1', material1Val, '', '', ''];
  worksheet.addRow([]);

  worksheet.mergeCells('A8:E8');
  worksheet.getCell('A8').value = '⚙️ PARÁMETROS DE PRODUCCIÓN Y PRECIOS';
  worksheet.getCell('A8').font = { name: 'Arial', size: 10, bold: true, color: { argb: '1E1B4B' } };
  worksheet.getCell('A8').fill = sectionFill;

  worksheet.getRow(9).values = ['Parámetro de Entrada', 'Valor', 'Unidad', 'Descripción', ''];
  ['A9', 'B9', 'C9', 'D9', 'E9'].forEach(c => worksheet.getCell(c).fill = resultHeaderFill);

  const parametrosData = [
    ['Base Material Nro 1', res.anchoMat, 'm', 'Base del diseño'],
    ['Altura Material Nro 1', res.altoMat, 'm', 'Altura del diseño'],
    ['Base del Plotter', res.anchoPlotter, 'm', 'Ancho útil de bobina'],
    ['Precio Total M²', res.precioTotalM2, '$ / m²', 'Precio combinado']
  ];

  parametrosData.forEach((rowVals, idx) => {
    const r = 10 + idx;
    worksheet.getRow(r).values = [rowVals[0], rowVals[1], rowVals[2], rowVals[3], ''];
    worksheet.mergeCells(`D${r}:E${r}`);
  });

  worksheet.addRow([]);
  worksheet.mergeCells('A15:E15');
  worksheet.getCell('A15').value = '📊 RESULTADOS DE PRODUCCIÓN (MÉTODO DE TIRAS BRUTAS)';
  worksheet.getCell('A15').font = { name: 'Arial', size: 10, bold: true, color: { argb: '1E1B4B' } };
  worksheet.getCell('A15').fill = sectionFill;

  worksheet.getRow(16).values = ['Métrica', 'Fórmula', 'Resultado', '', ''];
  worksheet.mergeCells('C16:E16');

  worksheet.getRow(17).values = ['Tiras Teóricas', '=B10/B12', '', '', ''];
  worksheet.getCell('C17').value = { formula: 'B10/B12', result: res.tirasTeoricas };
  worksheet.mergeCells('C17:E17');

  worksheet.getRow(18).values = ['Cantidad de Tiras (Paneles)', '=ROUNDUP(B17,0)', '', '', ''];
  worksheet.getCell('C18').value = { formula: 'ROUNDUP(B17, 0)', result: res.piezasPorTira };
  worksheet.mergeCells('C18:E18');

  worksheet.getRow(19).values = ['Metros Lineales (ML)', '=B18*B11', '', '', ''];
  worksheet.getCell('C19').value = { formula: 'B18*B11', result: res.metrosLineales };
  worksheet.mergeCells('C19:E19');

  worksheet.getRow(20).values = ['Metros Cuadrados Brutos (m²)', '=(B11*B12)*B18', '', '', ''];
  worksheet.getCell('C20').value = { formula: '(B11*B12)*B18', result: res.areaM2 };
  worksheet.getCell('C20').numFmt = '#,##0.00 "m²"';
  worksheet.mergeCells('C20:E20');

  worksheet.addRow([]);
  worksheet.mergeCells('A22:E22');
  worksheet.getCell('A22').value = '💰 PRESUPUESTO Y LIQUIDACIÓN BCV';
  worksheet.getCell('A22').font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFF' } };
  worksheet.getCell('A22').fill = greenTotalFill;

  worksheet.getRow(23).values = ['Tasa Dólar ($) BCV', res.tasaUSD, 'Bs. / USD', 'BCV', ''];
  worksheet.getRow(24).values = ['Tasa Euro (€) BCV', res.tasaEUR, 'Bs. / EUR', 'BCV', ''];

  worksheet.getRow(25).values = ['PRECIO TOTAL A AUTORIZAR ($ USD)', '', '', '', ''];
  worksheet.getCell('B25').value = { formula: 'B20*B13', result: res.totalUSD };
  worksheet.mergeCells('B25:E25');

  worksheet.getRow(26).values = ['Precio Total (Bs. USD)', '', '', '', ''];
  worksheet.getCell('B26').value = { formula: 'B25*B23', result: res.totalBsUSD };
  worksheet.mergeCells('B26:E26');

  worksheet.getRow(27).values = ['Precio Total (Bs. Euro)', '', '', '', ''];
  worksheet.getCell('B27').value = { formula: 'B25*B24', result: res.totalBsEUR };
  worksheet.mergeCells('B27:E27');

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${nroCotizacion}.xlsx`;
  a.click();
  window.URL.revokeObjectURL(url);
}

function inicializarCalculadoraFlotante() {
  const btnAbrir = document.getElementById('btn-abrir-calculadora');
  const btnCerrar = document.getElementById('btn-cerrar-calculadora');
  const modal = document.getElementById('modal-calculadora');
  const display = document.getElementById('calc-display');
  const botones = document.querySelectorAll('.calc-btn');

  if (!btnAbrir || !modal || !display) return;

  btnAbrir.addEventListener('click', () => {
    modal.classList.remove('hidden');
  });

  if (btnCerrar) {
    btnCerrar.addEventListener('click', () => {
      modal.classList.add('hidden');
    });
  }

  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      modal.classList.add('hidden');
    }
  });

  let expr = '0';

  botones.forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-val');
      
      if (val === 'C') {
        expr = '0';
      } else if (val === 'BACK') {
        if (expr.length > 1 && expr !== 'Error') {
          expr = expr.slice(0, -1);
        } else {
          expr = '0';
        }
      } else if (val === '=') {
        try {
          let limpia = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '.');
          let resultado = eval(limpia);
          expr = String(Math.round(resultado * 1000000) / 1000000).replace(/\./g, ',');
        } catch (err) {
          expr = 'Error';
        }
      } else if (val === ',') {
        const partes = expr.split(/[\+\-\*\/×÷]/);
        const segmentoActual = partes[partes.length - 1];
        if (!segmentoActual.includes(',')) {
          expr += ',';
        }
      } else {
        if (expr === '0' || expr === 'Error') {
          expr = val;
        } else {
          expr += val;
        }
      }
      display.value = expr;
    });
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  inicializarTema();
  if (window.lucide) lucide.createIcons();

  await actualizarTasasBCV();
  await obtenerSiguienteNumeroCotizacion();
  await cargarCatalogosSelects();
  await renderizarTablaRegistros();

  ['cliente', 'proyecto', 'material1', 'material2', 'otros', 'anchoPlotter'].forEach(configurarSelectorDinamico);

  ['anchoMaterial', 'altoMaterial', 'precio1', 'precio2', 'precioOtros'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', calcularCotizacion);
  });

  document.getElementById('filtro-buscar')?.addEventListener('input', (e) => {
    renderizarTablaRegistros(e.target.value);
  });

  inicializarCalculadoraFlotante();

  const formCotizador = document.getElementById('form-cotizacion');
  if (formCotizador) {
    formCotizador.addEventListener('submit', async (e) => {
      e.preventDefault();
      const resultados = calcularCotizacion();

      const editId = document.getElementById('edit-id').value;
      const clienteVal = await obtenerValorCampoYGuardar('cliente');
      const proyectoVal = await obtenerValorCampoYGuardar('proyecto');
      const material1Val = await obtenerValorCampoYGuardar('material1');
      const material2Val = await obtenerValorCampoYGuardar('material2');
      const otrosVal = await obtenerValorCampoYGuardar('otros');
      const anchoPlotterVal = await obtenerValorCampoYGuardar('anchoPlotter');

      const cotizacionData = {
        nroCotizacion: siguienteCotizacionCodigo,
        cliente: clienteVal,
        proyecto: proyectoVal,
        material: material1Val,
        material1: material1Val,
        material2: material2Val,
        otros: otrosVal,
        precio1: resultados.p1,
        precio2: resultados.p2,
        precioOtros: resultados.pOtros,
        anchoMaterial: parsearFloatVE(document.getElementById('anchoMaterial')?.value),
        altoMaterial: parsearFloatVE(document.getElementById('altoMaterial')?.value),
        anchoPlotter: parsearFloatVE(anchoPlotterVal),
        costoMaterial: resultados.precioTotalM2,
        ...resultados,
        fecha: new Date().toISOString()
      };

      if (editId) {
        await supabase.from('cotizaciones').update({
          cliente: cotizacionData.cliente,
          proyecto: cotizacionData.proyecto,
          material: cotizacionData.material1,
          ancho_material: cotizacionData.anchoMat,
          alto_material: cotizacionData.altoMat,
          ancho_plotter: cotizacionData.anchoPlotter,
          costo_material: cotizacionData.costoMaterial,
          tiras_teoricas: cotizacionData.tirasTeoricas,
          piezas_por_tira: cotizacionData.piezasPorTira,
          total_usd: cotizacionData.totalUSD,
          total_bs_usd: cotizacionData.totalBsUSD,
          total_bs_eur: cotizacionData.totalBsEUR
        }).eq('id', editId);

        await db.cotizaciones.update(Number(editId), cotizacionData);
        alert(`✅ Cotización actualizada correctamente.`);
      } else {
        await guardarCotizacionCloud(cotizacionData);
        await db.cotizaciones.add(cotizacionData);
        alert(`✅ Cotización ${cotizacionData.nroCotizacion} guardada y sincronizada en la nube correctamente`);
      }

      formCotizador.reset();
      document.getElementById('edit-id').value = '';
      document.getElementById('form-titulo-legend').textContent = 'Datos de la Cotización';
      document.getElementById('btn-submit-form').innerHTML = '<i data-lucide="save" class="w-5 h-5"></i> Calcular y Guardar Registro';
      
      await renderizarTablaRegistros();
      await obtenerSiguienteNumeroCotizacion();
    });
  }

  document.getElementById('btn-export-excel')?.addEventListener('click', descargarCotizacionExcel);

  document.getElementById('btn-borrar-todo-db')?.addEventListener('click', async () => {
    if (confirm('⚠️ ¿Estás completamente seguro de borrar TODOS los datos de la Base de Datos? Esta acción eliminará todo el historial local y de la nube.')) {
      try {
        await supabase.from('cotizaciones').delete().neq('id', 0);
        await db.cotizaciones.clear();
        await renderizarTablaRegistros();
        await obtenerSiguienteNumeroCotizacion();
        alert('✅ Todos los datos han sido borrados de la Base de Datos correctamente.');
      } catch (err) {
        console.error('Error al borrar todos los datos:', err);
        alert('⚠️ Ocurrió un error al intentar borrar los registros.');
      }
    }
  });

  document.getElementById('btn-nuevo')?.addEventListener('click', async () => {
    formCotizador?.reset();
    document.getElementById('edit-id').value = '';
    document.getElementById('form-titulo-legend').textContent = 'Datos de la Cotización';
    document.getElementById('btn-submit-form').innerHTML = '<i data-lucide="save" class="w-5 h-5"></i> Calcular y Guardar Registro';
    await obtenerSiguienteNumeroCotizacion();
    calcularCotizacion();
  });
});