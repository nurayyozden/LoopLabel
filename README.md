# LoopLabel
LoopLabel is a project for my Sensing and IoT class that simulates automatic textile sorting using NFC tags. It contains a GitHub-hosted webpage that takes photos of a garment and classifies its garment type, colour and fibre content; you then scan an NFC tag to a PN532 module system to save the data and attach the tag; then, the PN532 system also functions as a sorting system that places the garment left or right depending on its data and the sorting logic. This GitHub repo contains all of the code for the webpage, the ESP32 firmware for tag writing and sorting, the Python USB bridge that connects the ESP32 to the Supabase database, the database's SQL files, and the CAD files for the 3D-printed sorting platform.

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

## Acknowledgements

This project builds on the following open-source models, libraries and documentation.

### Models
- **Marqo-FashionCLIP** – garment category classification.
  M. C. Jung and J. Clark (2024). *Marqo-FashionCLIP and Marqo-FashionSigLIP*.
  [GitHub](https://github.com/marqo-ai/marqo-FashionCLIP) · [Hugging Face](https://huggingface.co/Marqo/marqo-fashionCLIP) · Apache 2.0
- **PaddleOCR** – care-label text detection and recognition.
  C. Cui, T. Sun et al. (2025). *PaddleOCR 3.0 Technical Report*. [arXiv:2507.05595](https://arxiv.org/abs/2507.05595).
  [GitHub](https://github.com/PaddlePaddle/PaddleOCR) · Apache 2.0

### Libraries
- [Seeed PN532](https://github.com/Seeed-Studio/PN532) – PN532 NFC reader driver (ESP32 firmware)
- [ESP32Servo](https://github.com/madhephaestus/ESP32Servo) – servo control (ESP32 firmware)
- [Supabase](https://supabase.com) – database, REST API and Realtime

### Datasheets and guides
- Handson Technology – [MG996R Servo User Guide](https://www.handsontec.com/dataspecs/motor_fan/MG996R.pdf)
- NXP (Philips) – [PN532/C1 Short Form Data Sheet](https://cdn-shop.adafruit.com/datasheets/pn532ds.pdf)
- Espressif – [ESP32-WROOM-32 Datasheet](https://documentation.espressif.com/esp32-wroom-32_datasheet_en.pdf)
- ESP32IO – [ESP32 MG996R Tutorial](https://esp32io.com/tutorials/esp32-mg996r)

### AI assistance
Claude was used to help write code, design the 3D-printed housing and produce the wiring diagram.
