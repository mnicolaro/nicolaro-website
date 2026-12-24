#!/usr/bin/env python3
"""Render NOAA radar-only precipitation accumulations, in inches."""
import datetime as dt
import gzip
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import tempfile

import numpy as np
from osgeo import gdal
from PIL import Image

shared=runpy.run_path(str(Path(__file__).with_name("update-snowfall.py")))
download=shared["download"]
X0,Y0,X1,Y1,WIDTH,HEIGHT=(shared[k] for k in ("X0","Y0","X1","Y1","WIDTH","HEIGHT"))
ROOT=Path(__file__).resolve().parents[1]/"weather"/"data-rain"
BASE="https://mrms.ncep.noaa.gov/2D"
PERIODS=(1,3,6,12,24,48,72)
BANDS=[(0.01,"#b4e8fd"),(0.10,"#69bcf5"),(0.25,"#257add"),(0.5,"#1559b5"),(1,"#189b70"),(2,"#8bc34a"),(3,"#ffe052"),(4,"#ff9a31"),(6,"#e63b39"),(8,"#ad237a"),(10,"#72158e"),(15,"#3c0a58")]

def main():
    ROOT.mkdir(parents=True,exist_ok=True)
    manifest=ROOT/"manifest.json"
    products=json.loads(manifest.read_text()).get("products",{}) if manifest.exists() else {}
    successes=0
    with tempfile.TemporaryDirectory() as directory:
        tmp=Path(directory)
        for h in PERIODS:
            product=f"RadarOnly_QPE_{h:02d}H"
            url=f"{BASE}/{product}/MRMS_{product}.latest.grib2.gz"
            try:
                download(url,tmp/"rain.gz")
                with gzip.open(tmp/"rain.gz","rb") as source, (tmp/"rain.grib2").open("wb") as out:
                    shutil.copyfileobj(source,out)
                ds=gdal.Open(str(tmp/"rain.grib2"))
                assert ds and ds.RasterCount==1 and ds.GetProjection()
                b=ds.GetRasterBand(1)
                md=b.GetMetadata()
                print(h,md,flush=True)
                end=dt.datetime.fromtimestamp(int(md["GRIB_VALID_TIME"].split()[0]),dt.timezone.utc)
                assert dt.timedelta(0)<=dt.datetime.now(dt.timezone.utc)-end<=dt.timedelta(hours=12)
                prior=products.get(str(h))
                if prior and dt.datetime.fromisoformat(prior["end"])>end:
                    continue
                # NOAA's operational MRMS GRIB2 table specifies mm for this exact product.
                unit=md.get("GRIB_UNIT","").lower().strip("[] ")
                if unit not in ("mm","kg/(m^2)","kg/m^2","kg m-2","kg/m2"):
                    raise ValueError("Unexpected GRIB unit: "+unit)
                grid=gdal.Warp("",ds,format="MEM",dstSRS="EPSG:3857",outputBounds=(X0,Y0,X1,Y1),width=WIDTH,height=HEIGHT,resampleAlg="near",outputType=gdal.GDT_Float32,dstNodata=-99999)
                raw=grid.ReadAsArray()
                valid=np.isfinite(raw)&(raw>=0)
                assert valid.sum()>10000
                arr=np.where(valid,raw/25.4,np.nan)
                rgba=np.zeros((HEIGHT,WIDTH,4),dtype=np.uint8)
                for level,color in BANDS:
                    rgba[np.isfinite(arr)&(arr>=level)]=[int(color[i:i+2],16) for i in (1,3,5)]+[255]
                png=tmp/"rain.png"
                Image.fromarray(rgba,"RGBA").save(png,optimize=True)
                version=hashlib.sha256(png.read_bytes()).hexdigest()[:16]
                name=f"rain-{h}.png"
                os.replace(png,ROOT/name)
                products[str(h)]={"image":name,"end":end.isoformat(),"source":url,"version":version,"units":"in"}
                print(f"Verified {h}h precipitation ending {end.isoformat()} ({version})",flush=True)
                successes+=1
                b=None;ds=None;grid=None
            except Exception as exc:
                print(f"{h}h unavailable: {exc!r}",flush=True)
    if not successes:
        raise SystemExit("No verified precipitation products; previous data intact.")
    temp=manifest.with_suffix(".tmp")
    temp.write_text(json.dumps({"source":"NOAA MRMS radar-only QPE","products":products},indent=2,sort_keys=True)+"\n")
    os.replace(temp,manifest)
    if successes!=len(PERIODS):
        raise SystemExit("Some products unavailable; retain previous published data.")

if __name__=="__main__":
    main()
