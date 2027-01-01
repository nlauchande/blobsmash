# Privacy and working offline

## Where do my files go?

Nowhere. Your browser opens the file and does the work on your device. blobsmash has no server that could receive it.

- No account, no cookies and no analytics.
- Your files are not stored. Close the tab and they are gone from blobsmash.
- Results are saved where your browser saves its downloads.
- Passwords you type for PDFs are kept in the tab's memory only.

One thing to look after yourself: a [saved model](predict-a-column.md#keep-the-model-for-later) holds some values from your file, so look at the list on the page before you share it.

## Check it yourself

1. Open a tool and use it once.
2. Turn off your wifi.
3. Use it again with one of your own files. It still works, because nothing needs to be sent.

If you know your browser's developer tools, open the Network tab while you work: the only requests are for the site's own files. The browser is also told to refuse requests from blobsmash to any other site.

## Using it offline

| Tool | Works offline |
| --- | --- |
| Combine files | After your first visit to the site |
| Find rows, Match two files | After you have opened a file in one of them once |
| Predict a column, Find odd rows | After you have used each of them once |

Find rows, Match two files, Predict a column and Find odd rows share an engine of about 8 MB. It downloads the first time and is then kept in your browser. The demo video needs a connection.

Clearing your browser's data for the site removes these copies. Visit again while you are online to get them back.

## Install it as an app

In Chrome or Edge, open the browser's menu and choose to install blobsmash. It then opens in its own window, like any other app, and doesn't need admin rights. On an iPhone or iPad, use **Share**, then **Add to Home Screen**.
