from flask import Flask, render_template, jsonify, request
import psycopg2
import psycopg2.extras
import json
import os
import pandas as pd
app = Flask(__name__)
MODEL_PATH = os.path.join(os.path.dirname(__file__), "forecast_model.json")
with open(MODEL_PATH, "r") as f:
    FORECAST_MODEL = json.load(f)
import ee
from flask import Flask, render_template, jsonify, request, Response
import requests
ee.Initialize(project = 'labs-sem1')
@app.route("/api/geoserver-featureinfo")
def geoserver_featureinfo():
    geoserver_url = request.args.get("url")
    if not geoserver_url:
        return jsonify({"error": "Missing url"}), 400

    try:
        r = requests.get(geoserver_url, timeout=20)
        return Response(
            r.content,
            status=r.status_code,
            content_type=r.headers.get("Content-Type", "application/json")
        )
    except Exception as e:
        return jsonify({"error": str(e)}), 500

from flask import send_file
import io
import pandas as pd

@app.route("/api/export-filtered")
def export_filtered():
    year = request.args.get("year", type=int)
    district_key = request.args.get("district_key", default=None, type=str)

    conn = get_conn()

    if district_key:
        query = """
            SELECT
                district_key, taluka_key, year,
                yield_tonnes_per_ha, predicted_yield, residual, abs_error,
                yield_anomaly, rain_anomaly, risk_flag,
                ndvi_integral, rainfall_sum,  temp_mean_season, temp_max_season , soil_ph
            FROM taluka_dashboard_metrics
            WHERE year = %s AND district_key = %s
            ORDER BY district_key, taluka_key
        """
        df = pd.read_sql(query, conn, params=[year, district_key])
        filename = f"dashboard_export_{district_key}_{year}.csv"
    else:
        query = """
            SELECT
                district_key, taluka_key, year,
                yield_tonnes_per_ha, predicted_yield, residual, abs_error,
                yield_anomaly, rain_anomaly, risk_flag,
                ndvi_integral, rainfall_sum,  temp_mean_season, temp_max_season , soil_ph
            FROM taluka_dashboard_metrics
            WHERE year = %s
            ORDER BY district_key, taluka_key
        """
        df = pd.read_sql(query, conn, params=[year])
        filename = f"dashboard_export_{year}.csv"

    conn.close()

    buffer = io.StringIO()
    df.to_csv(buffer, index=False)
    mem = io.BytesIO(buffer.getvalue().encode("utf-8"))
    mem.seek(0)

    return send_file(
        mem,
        mimetype="text/csv",
        as_attachment=True,
        download_name=filename
    )


DB_CONFIG = {
    "host": "localhost",
    "dbname": "SoybeanDashboard",
    "user": "postgres",
    "password": "postgres",
    "port": 5432
}

def get_conn():
    return psycopg2.connect(**DB_CONFIG)

@app.route("/")
def index():
    return render_template("index.html")

@app.route("/api/summary")
def api_summary():
    year = request.args.get("year", type=int)
    district_key = request.args.get("district_key", default=None, type=str)

    conn = get_conn()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    if district_key:
        cur.execute("""
            SELECT
                COUNT(*) AS taluka_count,
                AVG(yield_tonnes_per_ha) AS avg_yield,
                AVG(predicted_yield) AS avg_predicted_yield,
                AVG(rainfall_sum) AS avg_rainfall,
                AVG(ndvi_integral) AS avg_ndvi_integral
            FROM taluka_dashboard_metrics
            WHERE year = %s AND district_key = %s
        """, (year, district_key))
    else:
        cur.execute("""
            SELECT
                COUNT(*) AS taluka_count,
                AVG(yield_tonnes_per_ha) AS avg_yield,
                AVG(predicted_yield) AS avg_predicted_yield,
                AVG(rainfall_sum) AS avg_rainfall,
                AVG(ndvi_integral) AS avg_ndvi_integral
            FROM taluka_dashboard_metrics
            WHERE year = %s
        """, (year,))

    row = cur.fetchone()
    cur.close()
    conn.close()
    return jsonify(row)

@app.route("/api/taluka-series")
def api_taluka_series():
    district_key = request.args.get("district_key", type=str)
    taluka_key = request.args.get("taluka_key", type=str)

    conn = get_conn()
    cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)

    cur.execute("""
        SELECT
            year,
            yield_tonnes_per_ha,
            predicted_yield,
            rainfall_sum,
            ndvi_integral,
            temp_max_season,
            temp_mean_season,
            soil_ph,
            yield_anomaly,
            rain_anomaly,
            risk_flag
        FROM taluka_dashboard_metrics
        WHERE district_key = %s AND taluka_key = %s
        ORDER BY year
    """, (district_key, taluka_key))

    rows = cur.fetchall()
    cur.close()
    conn.close()
    return jsonify(rows)

@app.route("/api/gee-layer")
def gee_layer():
    layer_type = request.args.get("layer")
    year = int(request.args.get("year"))

    aoi = ee.FeatureCollection("projects/labs-sem1/assets/talukas_clean").geometry()

    start = ee.Date.fromYMD(year, 6, 1)
    end = ee.Date.fromYMD(year, 10, 31)

    # Sentinel-2 seasonal composite
    s2 = (
        ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
        .filterBounds(aoi)
        .filterDate(start, end)
        .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 20))
        .median()
        .clip(aoi)
    )

    if layer_type == "cc":
        image = s2.select(["B4", "B3", "B2"])
        vis = {"min": 0, "max": 3000, "bands": ["B4", "B3", "B2"]}

    elif layer_type == "fcc":
        image = s2.select(["B8", "B4", "B3"])
        vis = {"min": 0, "max": 3000, "bands": ["B8", "B4", "B3"]}

    elif layer_type == "lulc":
        dw = (
            ee.ImageCollection("GOOGLE/DYNAMICWORLD/V1")
            .filterBounds(aoi)
            .filterDate(start, end)
            .select("label")
        )

        image = dw.mode().clip(aoi)

        vis = {
            "min": 0,
            "max": 8,
            "palette": [
                "#419BDF",  # water
                "#397D49",  # trees
                "#88B053",  # grass
                "#7A87C6",  # flooded vegetation
                "#E49635",  # crops
                "#DFC35A",  # shrub/scrub
                "#C4281B",  # built
                "#A59B8F",  # bare
                "#B39FE1"   # snow/ice
            ]
        }

    elif layer_type == "ndvi":
        ndvi = s2.normalizedDifference(["B8", "B4"]).rename("NDVI")
        image = ndvi.clip(aoi)
        vis = {
            "min": 0.0,
            "max": 0.8,
            "palette": [
                "#8c510a", "#d8b365", "#f6e8c3",
                "#c7eae5", "#5ab4ac", "#01665e"
            ]
        }

    elif layer_type == "lst":
        # Landsat 8/9 Collection 2 Level 2
        l8 = (
            ee.ImageCollection("LANDSAT/LC08/C02/T1_L2")
            .filterBounds(aoi)
            .filterDate(start, end)
            .filter(ee.Filter.lt("CLOUD_COVER", 30))
        )

        l9 = (
            ee.ImageCollection("LANDSAT/LC09/C02/T1_L2")
            .filterBounds(aoi)
            .filterDate(start, end)
            .filter(ee.Filter.lt("CLOUD_COVER", 30))
        )

        landsat = l8.merge(l9)

        # ST_B10 scale factor for Landsat Collection 2 L2
        lst_c = landsat.map(
            lambda img: img.select("ST_B10")
            .multiply(0.00341802)
            .add(149.0)
            .subtract(273.15)
            .rename("LST")
            .copyProperties(img, img.propertyNames())
        ).median().clip(aoi)

        image = lst_c
        vis = {
            "min": 20,
            "max": 45,
            "palette": [
                "#313695", "#4575b4", "#74add1", "#abd9e9",
                "#fee090", "#fdae61", "#f46d43", "#d73027", "#a50026"
            ]
        }

    elif layer_type == "airtemp":
        # ERA5-Land daily aggregate; convert Kelvin to Celsius
        era5 = (
            ee.ImageCollection("ECMWF/ERA5_LAND/DAILY_AGGR")
            .filterBounds(aoi)
            .filterDate(start, end)
            .select("temperature_2m")
        )

        airtemp_c = era5.mean().subtract(273.15).rename("AirTemp").clip(aoi)

        image = airtemp_c
        vis = {
            "min": 20,
            "max": 40,
            "palette": [
                "#313695", "#4575b4", "#74add1", "#abd9e9",
                "#fee090", "#fdae61", "#f46d43", "#d73027", "#a50026"
            ]
        }

    else:
        return jsonify({"error": "Invalid layer"}), 400

    map_id = image.getMapId(vis)

    return jsonify({
        "tile_url": map_id["tile_fetcher"].url_format
    })

def apply_linear_model(row_dict, model_obj):
    y = model_obj["intercept"]
    for feat in model_obj["features"]:
        y += model_obj["coefficients"][feat] * float(row_dict.get(feat, 0.0))
    return y
@app.route("/api/forecast")
def api_forecast():
    forecast_year = request.args.get("year", default=2025, type=int)
    district_key = request.args.get("district_key", default=None, type=str)
    rain_scenario = request.args.get("rain_scenario", default="normal", type=str)
    ndvi_scenario = request.args.get("ndvi_scenario", default="normal", type=str)

    rain_factor_map = {
        "dry": 0.85,
        "normal": 1.00,
        "wet": 1.15
    }

    rain_factor = rain_factor_map.get(rain_scenario, 1.0)

    conn = get_conn()

    query = """
        WITH hist AS (
            SELECT
                district_key,
                taluka_key,
                AVG(yield_tonnes_per_ha) AS hist_yield,
                AVG(ndvi_mean_mean) AS ndvi_mean_mean,
                AVG(ndvi_integral) AS ndvi_integral,
                AVG(savi_mean_mean) AS savi_mean_mean,
                AVG(lswi_mean_mean) AS lswi_mean_mean,
                AVG(ndre_mean_mean) AS ndre_mean_mean,
                AVG(rainfall_sum) AS rainfall_sum,
                AVG(rainfall_mean) AS rainfall_mean,
                AVG(rainfall_max) AS rainfall_max
            FROM taluka_dashboard_metrics
            GROUP BY district_key, taluka_key
        ),
        latest_soil AS (
            SELECT DISTINCT ON (district_key, taluka_key)
                district_key,
                taluka_key,
                soil_clay,
                soil_sand,
                soil_soc,
                soil_ph
            FROM taluka_dashboard_metrics
            ORDER BY district_key, taluka_key, year DESC
        ),
        latest_yield AS (
            SELECT DISTINCT ON (district_key, taluka_key)
                district_key,
                taluka_key,
                yield_tonnes_per_ha AS last_yield
            FROM taluka_dashboard_metrics
            ORDER BY district_key, taluka_key, year DESC
        )
        SELECT
            h.*,
            s.soil_clay,
            s.soil_sand,
            s.soil_soc,
            s.soil_ph,
            l.last_yield
        FROM hist h
        LEFT JOIN latest_soil s
          ON h.district_key = s.district_key
         AND h.taluka_key = s.taluka_key
        LEFT JOIN latest_yield l
          ON h.district_key = l.district_key
         AND h.taluka_key = l.taluka_key
    """

    df = pd.read_sql(query, conn)
    conn.close()

    if district_key:
        df = df[df["district_key"] == district_key].copy()

    if df.empty:
        return jsonify([])

    # --- Scenario adjustment ---
    df["rainfall_sum"] *= rain_factor
    df["rainfall_mean"] *= rain_factor
    df["rainfall_max"] *= rain_factor

    # NDVI proxy tied to rainfall (more realistic)
    df["ndvi_integral"] *= (rain_factor ** 0.5)

    # --- Fix missing last_yield ---
    df["last_yield"] = df["last_yield"].fillna(df["hist_yield"])

    preds = []

    for _, row in df.iterrows():
        feat_row = row.to_dict()

        model_pred = apply_linear_model(feat_row, FORECAST_MODEL)

        # Limit model explosion
        model_pred = min(model_pred, row["hist_yield"] * 1.5)

        # Strong anchoring
        yhat = 0.85 * row["last_yield"] + 0.15 * model_pred

        # Dynamic taluka-wise bounds
        hist = row["hist_yield"]
        min_yield = hist * 0.6
        max_yield = hist * 1.4
        yhat = max(min_yield, min(max_yield, yhat))

        # Simple uncertainty estimate
        uncertainty = abs(model_pred - row["last_yield"]) * 0.35
        uncertainty = max(0.05, min(0.30, uncertainty))

        forecast_anomaly = yhat - hist
        forecast_delta = yhat - row["last_yield"]

        if forecast_anomaly < -0.20:
            forecast_risk = "High Risk"
        elif forecast_anomaly < -0.10:
            forecast_risk = "Watch"
        else:
            forecast_risk = "Normal"

        preds.append({
            "district_key": row["district_key"],
            "taluka_key": row["taluka_key"],
            "forecast_year": forecast_year,
            "forecast_yield": float(yhat),
            "historical_mean_yield": float(hist),
            "last_yield": float(row["last_yield"]),
            "forecast_anomaly": float(forecast_anomaly),
            "forecast_delta": float(forecast_delta),
            "forecast_uncertainty": float(uncertainty),
            "forecast_low": float(max(min_yield, yhat - uncertainty)),
            "forecast_high": float(min(max_yield, yhat + uncertainty)),
            "forecast_risk": forecast_risk,
            "rain_scenario": rain_scenario
        })
        
    return jsonify(preds)

@app.route("/api/forecast-compare")
def api_forecast_compare():
    forecast_year = request.args.get("year", default=2025, type=int)
    district_key = request.args.get("district_key", default=None, type=str)

    scenarios = ["dry", "normal", "wet"]
    all_outputs = {}

    for scenario in scenarios:
        with app.test_request_context(
            f"/api/forecast?year={forecast_year}&rain_scenario={scenario}" +
            (f"&district_key={district_key}" if district_key else "")
        ):
            resp = api_forecast()
            data = resp.get_json()

        for row in data:
            key = f"{row['district_key']}__{row['taluka_key']}"
            if key not in all_outputs:
                all_outputs[key] = {
                    "district_key": row["district_key"],
                    "taluka_key": row["taluka_key"],
                    "forecast_year": forecast_year
                }
            all_outputs[key][f"{scenario}_forecast"] = row["forecast_yield"]

    return jsonify(list(all_outputs.values()))

@app.route("/api/forecast-sensitivity")
def api_forecast_sensitivity():
    district_key = request.args.get("district_key", default=None, type=str)

    base_args = {"year": 2025}
    outputs = {}

    for scenario in ["dry", "normal", "wet"]:
        with app.test_request_context(
            f"/api/forecast?year=2025&rain_scenario={scenario}" +
            (f"&district_key={district_key}" if district_key else "")
        ):
            resp = api_forecast()
            data = resp.get_json()

        for row in data:
            key = f"{row['district_key']}__{row['taluka_key']}"
            if key not in outputs:
                outputs[key] = {
                    "district_key": row["district_key"],
                    "taluka_key": row["taluka_key"]
                }
            outputs[key][scenario] = row["forecast_yield"]

    results = []
    for key, row in outputs.items():
        dry = row.get("dry")
        normal = row.get("normal")
        wet = row.get("wet")

        if dry is None or normal is None or wet is None:
            continue

        sensitivity = wet - dry

        results.append({
            "district_key": row["district_key"],
            "taluka_key": row["taluka_key"],
            "dry_forecast": dry,
            "normal_forecast": normal,
            "wet_forecast": wet,
            "rainfall_sensitivity": sensitivity
        })

    return jsonify(results)
if __name__ == "__main__":
    app.run(debug=True)