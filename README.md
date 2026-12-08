# LoopLabel
LoopLabel is a project for my Sensing and IoT class that simulates automatic textile sorting using NFC tags. It contains a GitHub-hosted webpage that takes photos of a garment and classifies its garment type, colour and fibre content; you then scan an NFC tag to a PN532 module system to save the data and attach the tag; then, the PN532 system also functions as a sorting system that places the garment left or right depending on its data and the sorting logic. This GitHub repo contains all of the code for the webpage (web/), the ESP32 firmware for tag writing and sorting (src/), the Python USB bridge that connects the ESP32 to the Supabase database (tools/), the database's SQL files (supabase/), and the CAD files for the 3D-printed sorting platform (hardware/).

<img width="637" height="483" alt="Screenshot 2026-12-06 at 2 04 19 PM" src="https://github.com/user-attachments/assets/1a96296e-d143-42f5-96f2-e9607c418018" />

**Links:** [Project video](https://www.youtube.com/watch?v=86pGNOQVZIE) · [Live website](https://nurayyozden.github.io/LoopLabel/) · [Model statistics](https://nurayyozden.github.io/LoopLabel/stats.html)

## What's in this repo

| Folder | Contents |
| --- | --- |
| [`web/`](web/) | The webpage (photos, classification models, review, statistics page) |
| [`src/`](src/) | ESP32 firmware for tag writing and sorting |
| [`tools/`](tools/) | Python USB bridge that connects the ESP32 to the Supabase database |
| [`supabase/`](supabase/) | The database's SQL files |
| [`hardware/`](hardware/) | CAD files for the 3D-printed sorting platform |
| [`supabase_data/`](supabase_data/) | The data collected for my iteration of this project |

## Hardware

ESP32 DevKit · PN532 NFC module (I2C) · NTAG215 NFC tags · MG996R servo · 5 V 3 A supply · breadboard · iPhone (camera) · laptop (USB bridge)

## Setting it up

1. **Database:** create a Supabase project and run the SQL files in [`supabase/`](supabase/).
2. **Website:** see [web/README.md](web/README.md).
3. **ESP32 firmware and USB bridge:** see [src/nfc_station/README.md](src/nfc_station/README.md).
4. **Sorting platform:** see [hardware/README.md](hardware/README.md).
