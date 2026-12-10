Text recognition (OCR) for "Scan receipt", run inside the browser. The photo never leaves the device.
These files are copied unchanged from npm, so the app needs no outside server to read a receipt:

  tesseract.min.js, worker.min.js        tesseract.js 6.0.1            (Apache-2.0)
  tesseract-core-lstm.wasm.js            tesseract.js-core 6.1.2       (Apache-2.0)
  tesseract-core-simd-lstm.wasm.js       tesseract.js-core 6.1.2       (Apache-2.0)
  eng.traineddata.gz                     @tesseract.js-data/eng 1.0.0, 4.0.0_best_int (Apache-2.0)

To update: npm pack the three packages, copy the same files, keep library and core on the same major version.
The library picks one of the two core files by what the device supports; both must be here.
