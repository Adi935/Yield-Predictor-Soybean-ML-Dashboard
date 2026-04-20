const GEOSERVER_BASE = "http://localhost:8080/geoserver";
const WORKSPACE = "SoybeanDashboard";
const LAYER_NAME = "SoybeanDashboard:taluka_dashboard_view";

let map;
let geojsonLayer = null;
let trendChart = null;
let trendChartLarge = null;
let latestTrendPayload = null;
let selectedTaluka = null;
let selectedLayer = null;
let baseRasterLayer = null;
let geeLayer = null;
let choroplethOpacity = 0.78;

const opacitySlider = document.getElementById("opacitySlider");
const opacityValue = document.getElementById("opacityValue");
const yearSelect = document.getElementById("yearSelect");
const metricSelect = document.getElementById("metricSelect");
const districtFilter = document.getElementById("districtFilter");
const infoContent = document.getElementById("infoContent");
const legendMetric = document.getElementById("legendMetric");
const lulcLegend = document.getElementById("lulcLegend");
const rasterLegend = document.getElementById("rasterLegend");
const sumTalukas = document.getElementById("sumTalukas");
const sumYield = document.getElementById("sumYield");
const sumPredicted = document.getElementById("sumPredicted");
const sumRainfall = document.getElementById("sumRainfall");
const sumNdvi = document.getElementById("sumNdvi");
const exportBtn = document.getElementById("exportBtn");
const rasterSelect = document.getElementById("rasterSelect");
const forecastYearSelect = document.getElementById("forecastYearSelect");
const rainScenarioSelect = document.getElementById("rainScenarioSelect");
const ndviScenarioSelect = document.getElementById("ndviScenarioSelect");
const runForecastBtn = document.getElementById("runForecastBtn");
const trendCard = document.getElementById("trendCard");
const trendModal = document.getElementById("trendModal");
const trendModalBackdrop = document.getElementById("trendModalBackdrop");
const closeTrendModal = document.getElementById("closeTrendModal");


let forecastMode = false;
let forecastData = [];
let osmBase = null;
initMap();
bindControls();
loadGeoJsonLayer();
loadSummary(yearSelect.value);



function initMap() {
  map = L.map("map").setView([21.05, 78.7], 8);

  osmBase = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18,
    attribution: "&copy; OpenStreetMap contributors"
  }).addTo(map);

  baseRasterLayer = osmBase;

  // SCALE CONTROL
  L.control.scale({
    metric: true,
    imperial: false,
    position: "bottomleft",
    maxWidth: 140
  }).addTo(map);
}
async function updateBaseLayer() {
  const year = yearSelect.value;
  const type = rasterSelect.value;

  // Remove previous raster/base layer
  if (baseRasterLayer && map.hasLayer(baseRasterLayer)) {
    map.removeLayer(baseRasterLayer);
  }
  baseRasterLayer = null;

  // Remove previous GEE layer reference if separate
  if (geeLayer && map.hasLayer(geeLayer)) {
    map.removeLayer(geeLayer);
  }
  geeLayer = null;

  // Toggle LULC legend
  if (lulcLegend) {
    lulcLegend.classList.toggle("hidden", type !== "lulc");
  }

  // Update raster legend
  updateRasterLegend(type);

  // OSM
  if (type === "osm") {
    baseRasterLayer = osmBase;
    if (!map.hasLayer(baseRasterLayer)) {
      baseRasterLayer.addTo(map);
    }

    if (geojsonLayer) {
      geojsonLayer.bringToFront();
    }

    map.invalidateSize();
    return;
  }

  // WorldCover
  if (type === "worldcover") {
    baseRasterLayer = getWorldCoverLayer(year);
    baseRasterLayer.addTo(map);

    if (geojsonLayer) {
      geojsonLayer.bringToFront();
    }

    map.invalidateSize();
    return;
  }

  // Soybean Mask from GeoServer WMS
  if (type === "soybean") {
    const layerName = `SoybeanDashboard:soybean_mask_${year}`;

    baseRasterLayer = L.tileLayer.wms(
      "http://localhost:8080/geoserver/SoybeanDashboard/wms",
      {
        layers: layerName,
        styles: "soybean_mask_style",
        format: "image/png",
        transparent: true,
        version: "1.1.1",
        opacity: 1.0
      }
    );

    baseRasterLayer.addTo(map);

    if (geojsonLayer) {
      geojsonLayer.bringToFront();
    }

    map.invalidateSize();
    console.log("Loaded soybean layer:", layerName);
    return;
  }

  // GEE-driven layers
  try {
    const res = await fetch(`/api/gee-layer?layer=${type}&year=${year}`);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();

    if (!data.tile_url) {
      throw new Error("Missing tile_url in GEE response");
    }

    geeLayer = L.tileLayer(data.tile_url, {
      attribution: "Google Earth Engine",
      opacity: 0.9
    });

    baseRasterLayer = geeLayer;
    baseRasterLayer.addTo(map);

    if (geojsonLayer) {
      geojsonLayer.bringToFront();
    }

    map.invalidateSize();
  } catch (err) {
    console.error("GEE layer load failed:", err);
  }
}
function bindControls() {
  // Year change
  yearSelect.addEventListener("change", () => {
  forecastMode = false;
  loadGeoJsonLayer();
  loadSummary(yearSelect.value);
  updateBaseLayer();

  if (selectedTaluka) {
    loadTalukaSeries(
      selectedTaluka.district_key,
      selectedTaluka.taluka_key
    );
  }
});

  if (runForecastBtn) {
  runForecastBtn.addEventListener("click", async () => {
    await runForecast();
  });
}
  // Raster layer change (ONLY once)
  if (rasterSelect) {
    rasterSelect.addEventListener("change", updateBaseLayer);
  }

  // Metric change
  metricSelect.addEventListener("change", () => {
    forecastMode = false;
    loadGeoJsonLayer();
    legendMetric.textContent =
      metricSelect.options[metricSelect.selectedIndex].text;
  });

  // District filter
  districtFilter.addEventListener("change", () => {
    loadGeoJsonLayer();
    loadSummary(yearSelect.value);
  });

  // Export button
  if (exportBtn) {
    exportBtn.addEventListener("click", () => {
      const year = yearSelect.value;
      const district = districtFilter.value;

      let url = `/api/export-filtered?year=${year}`;
      if (district) {
        url += `&district_key=${district}`;
      }

      window.open(url, "_blank");
    });
  }



    // Opacity slider
    if (opacitySlider) {
  opacitySlider.addEventListener("input", () => {
    choroplethOpacity = Number(opacitySlider.value) / 100;
    if (opacityValue) {
      opacityValue.textContent = choroplethOpacity.toFixed(2);
    }
    loadGeoJsonLayer();
  });
}


  if (trendCard) {
    trendCard.addEventListener("click", () => {
      if (!latestTrendPayload) return;

      trendModal.classList.remove("hidden");
      drawLargeChart(
        latestTrendPayload.labels,
        latestTrendPayload.observed,
        latestTrendPayload.predicted,
        latestTrendPayload.rainfall,
        latestTrendPayload.ndvi,
        latestTrendPayload.tempMean,
        latestTrendPayload.tempMax
      );
    });
  }

  if (closeTrendModal) {
    closeTrendModal.addEventListener("click", () => {
      trendModal.classList.add("hidden");
    });
  }

  if (trendModalBackdrop) {
    trendModalBackdrop.addEventListener("click", () => {
      trendModal.classList.add("hidden");
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && trendModal && !trendModal.classList.contains("hidden")) {
      trendModal.classList.add("hidden");
    }
  });
}
function getCqlFilter() {
  const year = yearSelect.value;
  const district = districtFilter.value;

  let filter = `year=${year}`;
  if (district) {
    filter += ` AND district_key='${district}'`;
  }
  return filter;
}
function updateRasterLegend(type) {
  if (!rasterLegend) return;

  const year = yearSelect.value;

  if (type === "soybean") {
    rasterLegend.classList.remove("hidden");
    rasterLegend.innerHTML = `
      <strong>Soybean Mask (${year})</strong>
      <div style="margin-top:8px; font-size:12px;">
        <div>
          <span style="display:inline-block;width:14px;height:14px;background:#00cc00;margin-right:8px;border:1px solid #999;"></span>
          Soybean pixels
        </div>
      </div>
    `;
    return;
  }

  if (type === "ndvi") {
    rasterLegend.classList.remove("hidden");
    rasterLegend.innerHTML = `
      <strong>NDVI</strong>
      <div style="margin-top:8px; width:180px; height:12px;
        background: linear-gradient(to right, #8c510a, #f6e8c3, #01665e);
        border:1px solid #ccc;"></div>
      <div style="display:flex; justify-content:space-between; margin-top:4px; font-size:12px;">
        <span>0.0</span><span>0.8</span>
      </div>
    `;
    return;
  }

  if (type === "lst") {
    rasterLegend.classList.remove("hidden");
    rasterLegend.innerHTML = `
      <strong>LST (°C)</strong>
      <div style="margin-top:8px; width:180px; height:12px;
        background: linear-gradient(to right, #313695, #abd9e9, #fee090, #f46d43, #a50026);
        border:1px solid #ccc;"></div>
      <div style="display:flex; justify-content:space-between; margin-top:4px; font-size:12px;">
        <span>20</span><span>45</span>
      </div>
    `;
    return;
  }

  if (type === "airtemp") {
    rasterLegend.classList.remove("hidden");
    rasterLegend.innerHTML = `
      <strong>Air Temp (°C)</strong>
      <div style="margin-top:8px; width:180px; height:12px;
        background: linear-gradient(to right, #313695, #abd9e9, #fee090, #f46d43, #a50026);
        border:1px solid #ccc;"></div>
      <div style="display:flex; justify-content:space-between; margin-top:4px; font-size:12px;">
        <span>20</span><span>40</span>
      </div>
    `;
    return;
  }

  rasterLegend.classList.add("hidden");
}
async function loadGeoJsonLayer() {
  const cql = getCqlFilter();
  const metric = metricSelect.value;
  const params = new URLSearchParams({
    service: "WFS",
    version: "1.0.0",
    request: "GetFeature",
    typeName: LAYER_NAME,
    outputFormat: "application/json",
    cql_filter: cql
  });

  const url = `${GEOSERVER_BASE}/${WORKSPACE}/ows?${params.toString()}`;

  try {
    const res = await fetch(`/api/geoserver-featureinfo?url=${encodeURIComponent(url)}`);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();

    if (forecastMode) {
      renderForecastLayer(forecastData);
      return;
    }

    if (geojsonLayer) {
      map.removeLayer(geojsonLayer);
    }

    let minVal = null;
    let maxVal = null;

    if (metric !== "risk_flag") {
      const values = data.features
        .map(f => Number(f.properties[metric]))
        .filter(v => Number.isFinite(v));

      if (values.length > 0) {
        minVal = Math.min(...values);
        maxVal = Math.max(...values);
      }
    }

    geojsonLayer = L.geoJSON(data, {
    style: feature => baseStyle(feature, metric, minVal, maxVal),
    onEachFeature: (feature, layer) => {
        layer.on("click", () => {
        // reset previous selected layer
        if (selectedLayer) {
            geojsonLayer.resetStyle(selectedLayer);
        }

        // set new selected layer
        selectedLayer = layer;
        selectedLayer.setStyle(selectedStyle(feature, metric, minVal, maxVal));
        selectedLayer.bringToFront();

        const props = feature.properties;

        selectedTaluka = {
            district_key: props.district_key,
            taluka_key: props.taluka_key
        };

        renderTalukaInfo(props);
        loadTalukaSeries(props.district_key, props.taluka_key);
        });

        const isSoybeanMode = rasterSelect.value === "soybean";

        layer.bindTooltip(
          isSoybeanMode
            ? `${safeText(feature.properties.taluka_name)}<br>Soybean overlay`
            : `${safeText(feature.properties.taluka_name)}<br>${metricLabel(metric)}: ${safeNum(feature.properties[metric])}`,
          { sticky: true }
        );
    }
    }).addTo(map);

    if (!selectedTaluka && data.features.length > 0) {
      map.fitBounds(geojsonLayer.getBounds(), { padding: [20, 20] });
    }

    updateLegend(metric, minVal, maxVal);

  } catch (err) {
    console.error("GeoJSON load failed:", err);
  }
}
function selectedStyle() {
  return {
    color: "#f1e611",   // bright yellow border
    weight: 3,
    fillOpacity: Math.min(choroplethOpacity + 0.15, 1)
  };
}


async function runForecast() {
  const district = districtFilter.value;
  const forecastYear = forecastYearSelect.value;
  const rainScenario = rainScenarioSelect.value;
  const ndviScenario = ndviScenarioSelect.value;

  let url = `/api/forecast?year=${forecastYear}&rain_scenario=${rainScenario}&ndvi_scenario=${ndviScenario}`;
  if (district) {
    url += `&district_key=${district}`;
  }

  try {
    const res = await fetch(url);
    const data = await res.json();
    forecastData = data;
    forecastMode = true;
    renderForecastLayer(data);
  } catch (err) {
    console.error("Forecast failed:", err);
  }
}

function renderForecastLayer(data) {
  if (!data || data.length === 0) return;

  const forecastMap = {};
  data.forEach(d => {
    forecastMap[`${d.district_key}__${d.taluka_key}`] = d;
  });

  const metric = "forecast_delta";

  const values = data
    .map(d => Number(d.forecast_delta))
    .filter(v => !Number.isNaN(v));

  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);

  if (geojsonLayer) {
    map.removeLayer(geojsonLayer);
  }

  const cql = districtFilter.value
    ? `year=${yearSelect.value} AND district_key='${districtFilter.value}'`
    : `year=${yearSelect.value}`;

  const params = new URLSearchParams({
    service: "WFS",
    version: "1.0.0",
    request: "GetFeature",
    typeName: LAYER_NAME,
    outputFormat: "application/json",
    cql_filter: cql
  });

  const url = `${GEOSERVER_BASE}/${WORKSPACE}/ows?${params.toString()}`;

  fetch(`/api/geoserver-featureinfo?url=${encodeURIComponent(url)}`)
    .then(res => res.json())
    .then(geojson => {

      geojson.features.forEach(f => {
        const key = `${f.properties.district_key}__${f.properties.taluka_key}`;
        const fc = forecastMap[key];

        if (fc) {
          f.properties.forecast_yield = fc.forecast_yield;
          f.properties.forecast_anomaly = fc.forecast_anomaly;
          f.properties.forecast_delta = fc.forecast_delta;   
          f.properties.forecast_risk = fc.forecast_risk;
          f.properties.forecast_year = fc.forecast_year;
          f.properties.forecast_low = fc.forecast_low;
            f.properties.forecast_high = fc.forecast_high;
            f.properties.forecast_uncertainty = fc.forecast_uncertainty;
            f.properties.last_yield = fc.last_yield;
            f.properties.historical_mean_yield = fc.historical_mean_yield;
        } else {
          f.properties.forecast_delta = null;
        }
      });

      geojsonLayer = L.geoJSON(geojson, {
        style: feature => {
          const value = Number(feature.properties.forecast_delta);

          if (Number.isNaN(value)) {
            return {
              color: "#999",
              weight: 1,
              fillOpacity: 0.2,
              fillColor: "#ccc"
            };
          }

          return {
            color: "#222",
            weight: 1.2,
            fillOpacity: choroplethOpacity,
            fillColor: getDivergingColor(value, minVal, maxVal) // 
          };
        },

        onEachFeature: (feature, layer) => {
          layer.on("click", () => {
            if (selectedLayer) {
              geojsonLayer.resetStyle(selectedLayer);
            }

            selectedLayer = layer;

            selectedLayer.setStyle({
              color: "#f1e611",
              weight: 3,
              fillOpacity: Math.min(choroplethOpacity + 0.12, 1)
            });

            selectedLayer.bringToFront();
            renderForecastInfo(feature.properties);
          });

          layer.bindTooltip(
            `${safeText(feature.properties.taluka_name)}<br>Δ Yield: ${safeNum(feature.properties.forecast_delta)}`,
            { sticky: true } // 🔥 FIXED
          );
        }
      }).addTo(map);

      updateForecastLegend(minVal, maxVal);

      if (geeLayer) geojsonLayer.bringToFront();
    })
    .catch(err => console.error("Forecast GeoJSON render failed:", err));
}

function renderForecastInfo(props) {
  infoContent.innerHTML = `
    <div class="metric-row"><span class="metric-label">District</span><span>${safeText(props.district_name)}</span></div>
    <div class="metric-row"><span class="metric-label">Taluka</span><span>${safeText(props.taluka_name)}</span></div>
    <div class="metric-row"><span class="metric-label">Forecast Year</span><span>${safeNum(props.forecast_year, 0)}</span></div>
    <div class="metric-row"><span class="metric-label">Forecast Yield</span><span>${safeNum(props.forecast_yield)}</span></div>
    <div class="metric-row"><span class="metric-label">Range</span><span>${safeNum(props.forecast_low)} to ${safeNum(props.forecast_high)}</span></div>
    <div class="metric-row"><span class="metric-label">Uncertainty</span><span>± ${safeNum(props.forecast_uncertainty)}</span></div>
    <div class="metric-row"><span class="metric-label">Last Yield</span><span>${safeNum(props.last_yield)}</span></div>
    <div class="metric-row"><span class="metric-label">Historical Mean</span><span>${safeNum(props.historical_mean_yield)}</span></div>
    <div class="metric-row"><span class="metric-label">Forecast Delta</span><span>${safeNum(props.forecast_delta)}</span></div>
    <div class="metric-row"><span class="metric-label">Forecast Anomaly</span><span>${safeNum(props.forecast_anomaly)}</span></div>
    <div class="metric-row"><span class="metric-label">Forecast Risk</span><span>${safeText(props.forecast_risk)}</span></div>
  `;
}

function updateForecastLegend(minVal, maxVal) {
  const legend = document.getElementById("legend");
  legend.innerHTML = `
    <strong>Forecast Delta</strong>
    <div style="margin-top:8px; width: 180px; height: 12px;
      background: linear-gradient(to right, #b2182b, #f7f7f7, #2166ac);
      border: 1px solid #ccc;"></div>
    <div style="display:flex; justify-content:space-between; margin-top:4px; font-size:12px;">
      <span>${safeNum(minVal)}</span>
      <span>0</span>
      <span>${safeNum(maxVal)}</span>
    </div>
  `;
}
function styleFeature(feature, metric, minVal, maxVal) {
  const value = Number(feature.properties[metric]);
  return {
    color: "#222",
    weight: 1.2,
    fillOpacity: 0.78,
    fillColor: getColor(value, minVal, maxVal, metric)
  };
}

function getColor(value, minVal, maxVal, metric) {
  if (metric === "risk_flag") {
    return getRiskColor(value);
  }

  if (Number.isNaN(value)) return "#cccccc";

  if (metric === "yield_anomaly" || metric === "rain_anomaly" || metric === "residual") {
    return getDivergingColor(value, minVal, maxVal);
  }

  return getSequentialColor(value, minVal, maxVal);
}
function getRiskColor(value) {
  if (!value) return "#cccccc";

  const v = String(value).trim().toLowerCase();

  if (v === "watch") return "#fdae61";
  if (v === "normal") return "#1a9850";
  if (v === "high risk") return "#d73027";

  return "#cccccc";
}
function getDivergingColor(value, minVal, maxVal) {
  if (!Number.isFinite(value) || !Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return "#cccccc";
  }

  const maxAbs = Math.max(Math.abs(minVal), Math.abs(maxVal));
  if (!Number.isFinite(maxAbs) || maxAbs === 0) return "#f7f7f7";

  const t = value / maxAbs;

  if (t < 0) {
    const ratio = Math.abs(t);
    if (ratio > 0.8) return "#b2182b";
    if (ratio > 0.5) return "#d6604d";
    if (ratio > 0.2) return "#f4a582";
    return "#fddbc7";
  } else {
    const ratio = t;
    if (ratio > 0.8) return "#2166ac";
    if (ratio > 0.5) return "#4393c3";
    if (ratio > 0.2) return "#92c5de";
    return "#d1e5f0";
  }
}
function getSequentialColor(value, minVal, maxVal) {
  if (!Number.isFinite(value) || !Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return "#cccccc";
  }

  if (maxVal === minVal) return "#9ecae1";

  const t = (value - minVal) / (maxVal - minVal);

  if (t < 0.2) return "#f7fbff";
  if (t < 0.4) return "#c6dbef";
  if (t < 0.6) return "#6baed6";
  if (t < 0.8) return "#3182bd";
  return "#08519c";
}
function baseStyle(feature, metric, minVal, maxVal) {
  const isSoybeanMode = rasterSelect.value === "soybean";

  if (isSoybeanMode) {
    return {
      color: "#333",
      weight: 1.2,
      fillOpacity: 0.02,   
      fillColor: "#ffffff"
    };
  }

  const value = metric === "risk_flag"
    ? feature.properties[metric]
    : Number(feature.properties[metric]);

  return {
    color: "#222",
    weight: 1.2,
    fillOpacity: choroplethOpacity,
    fillColor: getColor(value, minVal, maxVal, metric)
  };
}
function updateLegend(metric, minVal, maxVal) {
  const legend = document.getElementById("legend");

  if (metric !== "risk_flag" && (!Number.isFinite(minVal) || !Number.isFinite(maxVal))) {
    legend.innerHTML = `
      <strong>${metricLabel(metric)}</strong>
      <div style="margin-top:8px; font-size:12px; color:#666;">No valid data</div>
    `;
    return;
  }


  if (metric === "risk_flag") {
    legend.innerHTML = `
      <strong>${metricLabel(metric)}</strong>
      <div style="margin-top:8px; font-size:12px;">
        <div><span style="display:inline-block;width:14px;height:14px;background:#d73027;margin-right:8px;border:1px solid #999;"></span>High Risk</div>
        <div style="margin-top:4px;"><span style="display:inline-block;width:14px;height:14px;background:#fdae61;margin-right:8px;border:1px solid #999;"></span>Watch</div>
        <div style="margin-top:4px;"><span style="display:inline-block;width:14px;height:14px;background:#1a9850;margin-right:8px;border:1px solid #999;"></span>Normal</div>
        <div style="margin-top:4px;"><span style="display:inline-block;width:14px;height:14px;background:#cccccc;margin-right:8px;border:1px solid #999;"></span>No Data</div>
      </div>
    `;
    return;
  }

  if (metric === "yield_anomaly" || metric === "rain_anomaly" || metric === "residual") {
    legend.innerHTML = `
      <strong>${metricLabel(metric)}</strong>
      <div style="margin-top:8px; width: 180px; height: 12px;
        background: linear-gradient(to right, #b2182b, #f7f7f7, #2166ac);
        border: 1px solid #ccc;"></div>
      <div style="display:flex; justify-content:space-between; margin-top:4px; font-size:12px;">
        <span>Low</span>
        <span>Normal</span>
        <span>High</span>
      </div>
    `;
    return;
  }

  legend.innerHTML = `
    <strong>${metricLabel(metric)}</strong>
    <div style="margin-top:8px; width: 180px; height: 12px;
      background: linear-gradient(to right, #f7fbff, #08519c);
      border: 1px solid #ccc;"></div>
    <div style="display:flex; justify-content:space-between; margin-top:4px; font-size:12px;">
      <span>${safeNum(minVal)}</span>
      <span>${safeNum(maxVal)}</span>
    </div>
  `;
}

function renderTalukaInfo(props) {
  infoContent.innerHTML = `
    <div class="metric-row"><span class="metric-label">District</span><span>${safeText(props.district_name)}</span></div>
    <div class="metric-row"><span class="metric-label">Taluka</span><span>${safeText(props.taluka_name)}</span></div>
    <div class="metric-row"><span class="metric-label">Year</span><span>${safeNum(props.year, 0)}</span></div>
    <div class="metric-row"><span class="metric-label">Observed Yield</span><span>${safeNum(props.yield_tonnes_per_ha)}</span></div>
    <div class="metric-row"><span class="metric-label">Predicted Yield</span><span>${safeNum(props.predicted_yield)}</span></div>
    <div class="metric-row"><span class="metric-label">Residual</span><span>${safeNum(props.residual)}</span></div>
    <div class="metric-row"><span class="metric-label">NDVI Integral</span><span>${safeNum(props.ndvi_integral)}</span></div>
    <div class="metric-row"><span class="metric-label">Rainfall Sum</span><span>${safeNum(props.rainfall_sum)}</span></div>
    <div class="metric-row"><span class="metric-label">Soil pH</span><span>${safeNum(props.soil_ph)}</span></div>
    <div class="metric-row"><span class="metric-label">Temp Mean (Season)</span><span>${safeNum(props.temp_mean_season)}</span></div>
<div class="metric-row"><span class="metric-label">Temp Max (Season)</span><span>${safeNum(props.temp_max_season)}</span></div>
    <div class="metric-row"><span class="metric-label">Yield Anomaly</span><span>${safeNum(props.yield_anomaly)}</span></div>
    <div class="metric-row"><span class="metric-label">Rainfall Anomaly</span><span>${safeNum(props.rain_anomaly)}</span></div>
    <div class="metric-row"><span class="metric-label">Risk</span><span>${safeText(props.risk_flag)}</span></div>
    <div class="metric-row"><span class="metric-label">Soybean Fraction</span><span>${safeNum(props.soy_fraction)}</span></div>
<div class="metric-row"><span class="metric-label">Soybean Area (m²)</span><span>${safeNum(props.soy_area_km2, 0)}</span></div>
<div class="metric-row"><span class="metric-label">Soybean NDVI P90</span><span>${safeNum(props.ndvi_p90_soy)}</span></div>
<div class="metric-row"><span class="metric-label">Soybean NDVI Amp</span><span>${safeNum(props.ndvi_amp_soy)}</span></div>
<div class="metric-row"><span class="metric-label">Soybean LSWI Mean</span><span>${safeNum(props.lswi_mean_soy)}</span></div>
  `;
}


function getWorldCoverLayer(year) {
  // WorldCover only has 2020 and 2021 products
  const wcLayer = (String(year) === "2020") ? "WORLDCOVER_2020_MAP" : "WORLDCOVER_2021_MAP";

  return L.tileLayer.wms("https://services.terrascope.be/wms/v2", {
    layers: wcLayer,
    format: "image/png",
    transparent: false,
    version: "1.1.1"
  });
}

async function loadSummary(year) {
  try {
    const district = districtFilter.value;
    let url = `/api/summary?year=${year}`;
    if (district) {
      url += `&district_key=${district}`;
    }

    const res = await fetch(url);
    const data = await res.json();

    sumTalukas.textContent = safeNum(data.taluka_count, 0);
    sumYield.textContent = safeNum(data.avg_yield);
    sumPredicted.textContent = safeNum(data.avg_predicted_yield);
    sumRainfall.textContent = safeNum(data.avg_rainfall);
    sumNdvi.textContent = safeNum(data.avg_ndvi_integral);
  } catch (err) {
    console.error("Summary load failed:", err);
  }
}

async function loadTalukaSeries(districtKey, talukaKey) {
  try {
    const res = await fetch(`/api/taluka-series?district_key=${districtKey}&taluka_key=${talukaKey}`);
    const rows = await res.json();

    const years = rows.map(r => r.year);
    const observed = rows.map(r => r.yield_tonnes_per_ha);
    const predicted = rows.map(r => r.predicted_yield);
    const rainfall = rows.map(r => r.rainfall_sum);
    const ndvi = rows.map(r => r.ndvi_integral);
    const tempMean = rows.map(r => r.temp_mean_season);
    const tempMax = rows.map(r => r.temp_max_season);

    drawChart(years, observed, predicted, rainfall, ndvi, tempMean, tempMax);
  } catch (err) {
    console.error("Taluka series load failed:", err);
  }
}
function drawChart(labels, observed, predicted, rainfall, ndvi, tempMean, tempMax) {
    latestTrendPayload = {
    labels,
    observed,
    predicted,
    rainfall,
    ndvi,
    tempMean,
    tempMax
  };
  const ctx = document.getElementById("trendChart").getContext("2d");

  if (trendChart) {
    trendChart.destroy();
  }

  trendChart = new Chart(ctx, {
    data: {
      labels,
      datasets: [
        {
          type: "line",
          label: "Observed Yield",
          data: observed,
          borderColor: "#2b8cbe",
          backgroundColor: "rgba(43,140,190,0.15)",
          tension: 0.25,
          yAxisID: "y"
        },
        {
          type: "line",
          label: "Predicted Yield",
          data: predicted,
          borderColor: "#ef5675",
          backgroundColor: "rgba(239,86,117,0.15)",
          tension: 0.25,
          yAxisID: "y"
        },
        {
          type: "bar",
          label: "Rainfall",
          data: rainfall,
          yAxisID: "y1"
        },
        {
          type: "line",
          label: "NDVI Integral",
          data: ndvi,
          borderColor: "#31a354",
          backgroundColor: "rgba(49,163,84,0.15)",
          tension: 0.25,
          yAxisID: "y2"
        },
        {
          type: "line",
          label: "Temp Mean",
          data: tempMean,
          borderColor: "#ff7f0e",
          backgroundColor: "rgba(255,127,14,0.15)",
          tension: 0.25,
          yAxisID: "y3"
        },
        {
          type: "line",
          label: "Temp Max",
          data: tempMax,
          borderColor: "#d62728",
          backgroundColor: "rgba(214,39,40,0.15)",
          tension: 0.25,
          yAxisID: "y3"
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      scales: {
        y: {
          position: "left",
          title: {
            display: true,
            text: "Yield"
          }
        },
        y1: {
          position: "right",
          title: {
            display: true,
            text: "Rainfall"
          },
          grid: {
            drawOnChartArea: false
          }
        },
        y2: {
          display: false
        },
        y3: {
          position: "right",
          title: {
            display: true,
            text: "Temperature"
          },
          grid: {
            drawOnChartArea: false
          }
        }
      }
    }
  });
}

function drawLargeChart(labels, observed, predicted, rainfall, ndvi, tempMean, tempMax) {
  const canvas = document.getElementById("trendChartLarge");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");

  if (trendChartLarge) {
    trendChartLarge.destroy();
  }

  trendChartLarge = new Chart(ctx, {
    data: {
      labels,
      datasets: [
        {
          type: "line",
          label: "Observed Yield",
          data: observed,
          borderColor: "#2b8cbe",
          backgroundColor: "rgba(43,140,190,0.15)",
          tension: 0.25,
          borderWidth: 3,
          pointRadius: 4,
          yAxisID: "y"
        },
        {
          type: "line",
          label: "Predicted Yield",
          data: predicted,
          borderColor: "#ef5675",
          backgroundColor: "rgba(239,86,117,0.15)",
          tension: 0.25,
          borderWidth: 3,
          pointRadius: 4,
          yAxisID: "y"
        },
        {
          type: "bar",
          label: "Rainfall",
          data: rainfall,
          yAxisID: "y1"
        },
        {
          type: "line",
          label: "NDVI Integral",
          data: ndvi,
          borderColor: "#31a354",
          backgroundColor: "rgba(49,163,84,0.15)",
          tension: 0.25,
          borderWidth: 3,
          pointRadius: 4,
          yAxisID: "y2"
        },
        {
          type: "line",
          label: "Temp Mean",
          data: tempMean,
          borderColor: "#ff7f0e",
          backgroundColor: "rgba(255,127,14,0.15)",
          tension: 0.25,
          borderWidth: 3,
          pointRadius: 4,
          yAxisID: "y3"
        },
        {
          type: "line",
          label: "Temp Max",
          data: tempMax,
          borderColor: "#d62728",
          backgroundColor: "rgba(214,39,40,0.15)",
          tension: 0.25,
          borderWidth: 3,
          pointRadius: 4,
          yAxisID: "y3"
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        intersect: false
      },
      plugins: {
        legend: {
          position: "top",
          labels: {
            boxWidth: 18,
            padding: 14,
            font: {
              size: 14
            }
          }
        },
        tooltip: {
          enabled: true
        }
      },
      scales: {
        x: {
          ticks: {
            font: {
              size: 13
            }
          }
        },
        y: {
          position: "left",
          title: {
            display: true,
            text: "Yield",
            font: {
              size: 14
            }
          },
          ticks: {
            font: {
              size: 12
            }
          }
        },
        y1: {
          position: "right",
          title: {
            display: true,
            text: "Rainfall",
            font: {
              size: 14
            }
          },
          grid: {
            drawOnChartArea: false
          },
          ticks: {
            font: {
              size: 12
            }
          }
        },
        y2: {
          display: false
        },
        y3: {
          position: "right",
          title: {
            display: true,
            text: "Temperature",
            font: {
              size: 14
            }
          },
          grid: {
            drawOnChartArea: false
          },
          ticks: {
            font: {
              size: 12
            }
          }
        }
      }
    }
  });
}

function metricLabel(metric) {
  const labels = {
    yield_tonnes_per_ha: "Observed Yield",
    predicted_yield: "Predicted Yield",
    residual: "Residual",
    abs_error: "Absolute Error",
    rainfall_sum: "Rainfall Sum",
    ndvi_integral: "NDVI Integral",
    soil_ph: "Soil pH",
    risk_flag: "Risk Flag",
    yield_anomaly: "Yield Anomaly",
    rain_anomaly: "Rainfall Anomaly",
    temp_mean_season: "Temperature Mean (Season)",
    temp_max_season: "Temperature Max (Season)",
    soy_fraction: "Soybean Fraction",
    soy_area_km2: "Soybean Area (km²)",
    ndvi_p90_soy: "Soybean NDVI P90",
    ndvi_amp_soy: "Soybean NDVI Amplitude",
    lswi_mean_soy: "Soybean LSWI Mean"
    };
  return labels[metric] || metric;
}
function safeNum(v, digits = 2) {
  const num = Number(v);
  if (!Number.isFinite(num)) return "-";
  return num.toFixed(digits);
}

function safeText(v) {
  if (v === null || v === undefined || v === "") return "-";
  return String(v);
}

// \copy soybean_features_stage FROM 'L:/SIGSem2/SoybeanDashboard/soybean_features_2019_2024.csv' WITH (FORMAT csv, HEADER true);