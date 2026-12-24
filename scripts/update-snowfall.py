#!/usr/bin/env python3
"""Publish georeferenced NOHRSC snowfall PNGs and a timestamped manifest.
Only publish source rasters with explicit, recognized snowfall units.
"""
import datetime as dt
import hashlib
import json
import math
import os
from pathlib import Path
import tempfile
import urllib.request
import urllib.error

import numpy as np
from osgeo import gdal
from PIL import Image

gdal.UseExceptions()
UTC = dt.timezone.utc
ROOT = Path(__file__).resolve().parents[1] / "weather" / "data-snow"
BASE = "https://www.nohrsc.noaa.gov/snowfall_v2/data"
PERIODS = ("6", "24", "48", "72", "season")
BANDS = [(0.1,"#cde6ff"),(1,"#85bbf5"),(2,"#4b8ee6"),(3,"#2661c6"),(4,"#2d339e"),(6,"#80bd42"),(8,"#ffe04b"),(12,"#ff9b36"),(18,"#ec522f"),(24,"#b61730"),(36,"#ab56b9"),(48,"#661886"),(72,"#42105c"),(120,"#220a3d")]

def merc(lon, lat):
    return (6378137*math.radians(lon), 6378137*math.log(math.tan(math.pi/4+math.radians(lat)/2)))

X0,Y0=merc(-130,20)
X1,Y1=merc(-62,52)
WIDTH=2200
HEIGHT=round(WIDTH*(Y1-Y0)/(X1-X0))

def candidates(period, now):
    step=6 if period=="6" else 12 if period=="24" else 24
    anchor=now.replace(minute=0,second=0,microsecond=0)
    if step==24:
        anchor=anchor.replace(hour=12)
        if anchor>now:
            anchor-=dt.timedelta(days=1)
    else:
        anchor=anchor.replace(hour=anchor.hour//step*step)
    for k in range(4):
        end=anchor-dt.timedelta(hours=k*step)
        date=end.strftime("%Y%m%d%H")
        season_year=end.year if (end.month,end.day)>=(10,1) else end.year-1
        stem=(f"sfav2_CONUS_{season_year}093012_to_{date}" if period=="season" else f"sfav2_CONUS_{period}h_{date}")
        yield end, f"{BASE}/{end:%Y%m}/{stem}"

def inch_factor(unit):
    unit=str(unit or "").strip().lower().replace(" ","")
    return {"in":1,"inch":1,"inches":1,"m":39.37007874,"meter":39.37007874,"meters":39.37007874,"metre":39.37007874,"metres":39.37007874,"cm":1/2.54,"centimeter":1/2.54,"centimeters":1/2.54,"mm":1/25.4,"millimeter":1/25.4,"millimeters":1/25.4}.get(unit)

def units(ds,b):
    bm=b.GetMetadata() or {}
    dm=ds.GetMetadata() or {}
    var=bm.get("NETCDF_VARNAME","")
    for u in (b.GetUnitType(),bm.get("units"),bm.get("UNITTYPE"),dm.get("units"),dm.get(var+"#units")):
        fac=inch_factor(u)
        if fac is not None:
            return fac
    return None

def read_data(path):
    root=gdal.Open(str(path))
    if root is None:
        raise ValueError("Unreadable NOAA raster")
    datasets=[root] if root.RasterCount else []
    for name,description in root.GetSubDatasets():
        if "snow" in (name+" "+description).lower():
            datasets.append(gdal.Open(name))
    if not datasets:
        sub=root.GetSubDatasets()
        if len(sub)==1:
            datasets=[gdal.Open(sub[0][0])]
    for ds in datasets:
        if not ds or ds.RasterCount!=1:
            continue
        b=ds.GetRasterBand(1)
        factor=units(ds,b)
        if factor is None or not ds.GetProjection():
            continue
        src=gdal.Warp("",ds,format="MEM",dstSRS="EPSG:3857",outputBounds=(X0,Y0,X1,Y1),width=WIDTH,height=HEIGHT,
                      resampleAlg="near",outputType=gdal.GDT_Float32,dstNodata=-99999)
        if src is None:
            continue
        raw=src.ReadAsArray()
        scl=b.GetScale()
        off=b.GetOffset()
        valid=np.isfinite(raw) & (raw>=0) & (raw!=-99999)
        vals=(raw*(scl if scl is not None else 1)+(off if off is not None else 0))*factor
        valid &= np.isfinite(vals) & (vals>=0)
        if not np.any(valid):
            raise ValueError("Raster contains no valid snowfall grid cells")
        return np.where(valid,vals,np.nan)
    raise ValueError("No georeferenced raster with explicit inches/meters/cm/mm units")

def render(arr, path):
    rgba=np.zeros((HEIGHT,WIDTH,4),dtype=np.uint8)
    for level,color in BANDS:
        m=np.isfinite(arr) & (arr>=level)
        rgba[m]=[int(color[i:i+2],16) for i in (1,3,5)]+[255]
    Image.fromarray(rgba,"RGBA").save(path,optimize=True)

def download(url,path):
    req=urllib.request.Request(url,headers={"User-Agent":"NicolaroWeatherWall NOAA snowfall overlay (nicolaro.com)"})
    with urllib.request.urlopen(req,timeout=40) as r, path.open("wb") as out:
        while True:
            chunk=r.read(1024*1024)
            if not chunk:
                break
            out.write(chunk)
            if out.tell()>100*1024*1024:
                raise ValueError("NOAA raster exceeded 100 MB")

def main():
    ROOT.mkdir(parents=True,exist_ok=True)
    manifest=ROOT/"manifest.json"
    old=json.loads(manifest.read_text()) if manifest.exists() else {"products":{}}
    products=old.get("products",{})
    now=dt.datetime.now(UTC)
    succeeded=0
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp)
        for period in PERIODS:
            for end,stem in candidates(period,now):
                prior=products.get(period)
                if prior and dt.datetime.fromisoformat(prior["end"])>end:
                    break
                success=False
                for ext in (".nc",".tif"):
                    url=stem+ext
                    src=tmp/("source"+ext)
                    try:
                        download(url,src)
                        arr=read_data(src)
                        png=tmp/"render.png"
                        render(arr,png)
                        version=hashlib.sha256(png.read_bytes()).hexdigest()[:16]
                        name=f"snow-{period}.png"
                        entry={"image":name,"end":end.isoformat(),"source":url,"version":version,"units":"in"}
                        if entry!=prior or not (ROOT/name).exists():
                            os.replace(png,ROOT/name)
                            products[period]=entry
                        print(f"Verified {period} snowfall ending {end.isoformat()} ({version})",flush=True)
                        succeeded+=1
                        success=True
                        break
                    except Exception as exc:
                        print(f"{period} {url}: {exc}",flush=True)
                if success:
                    break
    if not succeeded:
        raise SystemExit("No verified snowfall products downloaded; previous data left intact.")
    out={"source":"NOAA NOHRSC National Gridded Snowfall Analysis","products":products}
    temporary=manifest.with_suffix(".tmp")
    temporary.write_text(json.dumps(out,indent=2,sort_keys=True)+"\n")
    os.replace(temporary,manifest)
    missing=[p for p in PERIODS if p not in products]
    if missing:
        print("Unavailable periods: "+", ".join(missing),flush=True)

if __name__=="__main__":
    main()
