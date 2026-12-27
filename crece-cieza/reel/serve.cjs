// Serves the Reel page and saves the frames it posts to build/frames.
const http = require('http'), fs = require('fs'), path = require('path')
const build = path.join(__dirname, 'build'), frames = path.join(build, 'frames')
const roots = [build, __dirname, path.join(__dirname, '../public')]
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' }
fs.mkdirSync(frames, { recursive: true })
http.createServer((req, res) => {
	if (req.method === 'POST') {
		const body = []
		req.on('data', (d) => body.push(d)).on('end', () => {
			const n = req.url.match(/^\/frame\/(\d+)$/)?.[1]
			if (n) fs.writeFileSync(path.join(frames, n.padStart(4, '0') + '.jpg'), Buffer.concat(body))
			else console.log(req.url, Buffer.concat(body).toString())
			res.end()
		})
		return
	}
	const url = decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html')
	const file = roots.map((r) => path.join(r, path.normalize(url))).find((f) => fs.existsSync(f))
	if (!file) { res.statusCode = 404; return res.end() }
	res.setHeader('content-type', types[path.extname(file)] ?? 'application/octet-stream')
	fs.createReadStream(file).pipe(res)
}).listen(process.env.PORT ?? 8201, '127.0.0.1')
