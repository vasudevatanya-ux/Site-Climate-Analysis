# Data folder

Place London brownfield site data here so the app can load it client-side. No server-side processing happens — parsing occurs entirely in the browser when the app starts.

## Option A — GeoJSON (recommended, and required for GeoPackage sources)

Add a single file:

```
public/data/brownfields.geojson
```

Coordinates must be in WGS84 (EPSG:4326, plain longitude/latitude) — Leaflet cannot render other coordinate systems.

Browsers cannot parse `.gpkg` files directly (a GeoPackage is a SQLite database, not something a client-side library like `shpjs` understands), so if your source data is a GeoPackage, convert it to GeoJSON first, reprojecting to WGS84 if needed:

- **QGIS**: right-click the layer → Export → Save Features As... → format `GeoJSON`, CRS `EPSG:4326`, save as `brownfields.geojson`.
- **ogr2ogr** (GDAL): `ogr2ogr -f GeoJSON -t_srs EPSG:4326 brownfields.geojson Brownfield_Register.gpkg <layer_name>`

This app's own `brownfields.geojson` was generated the same way from an OSGB36 / British National Grid (EPSG:27700) GeoPackage using a one-off Python script (`sqlite3` + `shapely` + `pyproj`) that decodes the GeoPackage geometry blobs and reprojects them to WGS84.

## Option B — zipped shapefile

Add a single file:

```
public/data/brownfields.zip
```

The zip should contain the full shapefile set at its root: `.shp`, `.dbf`, `.shx` and `.prj`.

## Option C — raw shapefile parts

Add the four files directly, all sharing the same base name:

```
public/data/brownfields.shp
public/data/brownfields.dbf
public/data/brownfields.shx
public/data/brownfields.prj
```

## Load order

The app checks for `brownfields.geojson` first, then `brownfields.zip`, then falls back to the raw `brownfields.shp` set.

## Where to get London brownfield data

The UK Brownfield Land Register (published by local planning authorities and aggregated on data.gov.uk) is a good source — download a borough's register and export it as GeoJSON or a shapefile, or combine several boroughs before adding it here.

The app reads whichever attribute fields are present and displays them sensibly — there is no fixed schema requirement, though registers that include a name/address field, a reference field and a hectare figure will show the richest sidebar and popup detail. Registers with only geometry and an ID field (as with a plain `OBJECTID`/`fid`-only extract) will still render correctly; sites just show as "Site {id}" with a reference number instead of a name.

## `thames.geojson`

This file is bundled reference data, not something you need to supply — it's the River Thames centreline (as a `MultiLineString`, sourced from OpenStreetMap via the Overpass API) used to power the "within 1km of the Thames" toggle. It's fetched client-side the same way as the site data. If it's missing or fails to load, the toggle in the sidebar is disabled but the rest of the app works normally.
