/* Magic Mirror
 * Module: MMM-Memo
 *
 * By Schnibel @schnibel
 * March 2017
 * MIT Licensed.
 *
 */

const NodeHelper = require("node_helper");
const url = require("url");
const fs = require("fs");

module.exports = NodeHelper.create({
	
	start: function() {
		this.memoFilesByTitle = {};
		this.memosByFile = {};
		this.defaultMemoFilename = null;
		this.memos = [];

		this.expressApp.get('/AddMemo', (req, res) => {

			var query = url.parse(req.url, true).query;
			var level = query.level;
			var memoTitle = query.memoTitle;
			var item = query.item;

            if (typeof level === "undefined") {
                level = "INFO";
                console.log("automatically set level to INFO");
            }

			if (memoTitle == null && item == null && level == null) {
				res.send({"status": "failed", "error": "No 'memoTitle', 'level' and 'item' given."});
			}
			else if (memoTitle == null) {
				res.send({"status": "failed", "error": "No 'memoTitle' given."});
			}
			else if (item == null){
				res.send({"status": "failed", "error": "No 'item' given."});
			}
			else if (level == null) {
				res.send({"status": "failed", "error": "No 'level' given."});
			}
			else {
				memoTitle = memoTitle.toLowerCase();
				var memoFilename = this.resolveMemoFilename(memoTitle);
				if (memoFilename == null) {
					res.send({"status": "failed", "error": "No memo file is configured for memoTitle '" + memoTitle + "'."});
					return;
				}
				this.memoFilesByTitle[memoTitle] = memoFilename;
				var new_item = {"memoTitle": memoTitle, "level": level, "item": item, "timestamp": new Date()};
				res.send({"status": "success", "item": new_item});
				this.storeMemos(new_item, memoFilename);
				this.sendSocketNotification("INIT", this.memos);
			}
		}),

		this.expressApp.get('/RemoveMemo', (req, res) => {

			var query = url.parse(req.url, true).query;
			var memoTitle = query.memoTitle;
			var item = query.item;

			if (memoTitle == null && item == null){
				res.send({"status": "failed", "error": "No 'memoTitle' and 'item' given."});
			}
			else if (memoTitle == null) {
				res.send({"status": "failed", "error": "No 'memoTitle' given."});
			}
			else if (item == null) {
				res.send({"status": "failed", "error": "No 'item' given."});
			}
			else {
				memoTitle = memoTitle.toLowerCase();
				var memoFilename = this.resolveMemoFilename(memoTitle);
				if (memoFilename == null) {
					res.send({"status": "failed", "error": "No memo file is configured for memoTitle '" + memoTitle + "'."});
					return;
				}
				this.memoFilesByTitle[memoTitle] = memoFilename;
				var old_item = {"memoTitle": memoTitle, "item": item};
				res.send({"status": "success", "payload": old_item});
			    this.removeMemos(old_item, memoFilename);
				this.sendSocketNotification("INIT", this.memos);
			}
		});

		this.expressApp.get('/DisplayMemo', (req, res) => {

			var query = url.parse(req.url, true).query;
			var memoTitle = query.memoTitle;
			var item = query.item;

			if (memoTitle == null && item == null){
				res.send({"status": "failed", "error": "No 'memoTitle' and 'item' given."});
			}
			else if (memoTitle == null) {
				res.send({"status": "failed", "error": "No 'memoTitle' given."});
			}
			else if (item == null) {
				res.send({"status": "failed", "error": "No 'item' given."});
			}
			else {
				memoTitle = memoTitle.toLowerCase();
				var memoFilename = this.resolveMemoFilename(memoTitle);
				if (memoFilename == null) {
					res.send({"status": "failed", "error": "No memo file is configured for memoTitle '" + memoTitle + "'."});
					return;
				}
				this.memoFilesByTitle[memoTitle] = memoFilename;
				var display_item = {"memoTitle": memoTitle, "item": item};
				res.send({"status": "success", "payload": display_item});
			    this.displayMemos(display_item, memoFilename);
			}
		});

		this.expressApp.get('/ListMemos', (req, res) => {
			// Optional: filter by memoTitle ?memoTitle=...
			const query = url.parse(req.url, true).query;
			const memoTitle = (query.memoTitle || '').toLowerCase().trim();

			try {
				// Prefer reading the file so the response always matches what's persisted.
				let memos = [];

				if (this.memoFilename && this.fileExists(this.memoFilename)) {
				const raw = fs.readFileSync(this.memoFilename, 'utf8');
				const parsed = JSON.parse(raw);
				memos = Array.isArray(parsed?.memos) ? parsed.memos : [];
				} else if (Array.isArray(this.memos)) {
				// Fallback to in-memory (e.g., if file not created yet)
				memos = this.memos;
				}

				if (memoTitle) {
				memos = memos.filter(m => (m?.memoTitle || '').toLowerCase() === memoTitle);
				}

				res.set('Content-Type', 'application/json');
				res.status(200).send({
				status: "success",
				count: memos.length,
				memos
				});
			} catch (err) {
				res.status(500).send({
				status: "failed",
				error: "Unable to read/parse memo file",
				details: String(err?.message || err)
				});
			}
		});

	},
	
	socketNotificationReceived: function(notification, payload) {

		if(notification === "LOAD_MEMOS"){
		    this.memoTitle = payload.memoTitle.toLowerCase();
			this.memoMaxItems = payload.memoMaxItems;
			this.memoFilename = payload.memoFilename;
			this.memoFilesByTitle[this.memoTitle] = this.memoFilename;
			if (this.defaultMemoFilename == null) this.defaultMemoFilename = this.memoFilename;
			console.log("MMM-Memo memoTitle '" + this.memoTitle + "' using memo file: '" + this.memoFilename + "'");
			this.loadMemos(this.memoTitle);
		}
	},

	storeMemos: function(item, memoFilename){
		this.refreshMemosFromFile(memoFilename);
		this.memosByFile[memoFilename].push(item);
		this.writeMemosToFile(memoFilename);
		this.memos = this.mergeMemoFiles();
	},


	loadMemos: function(memoTitle){
		var memoFilename = this.resolveMemoFilename(memoTitle);
		this.refreshMemosFromFile(memoFilename);
		this.sendSocketNotification("INIT", this.memos);
    	},

    removeMemos: function(old_item, memoFilename){
		this.refreshMemosFromFile(memoFilename);
		var memos = this.memosByFile[memoFilename];

        var j = 0;
        for (var i = memos.length - 1; i >= 0; i--) {
            if (memos[i].memoTitle.toLowerCase() == old_item.memoTitle.toLowerCase()) {
                if (old_item.item == 'ALL') memos.splice(i, 1);
                else {
                    j = j+1;
                    if (j == old_item.item) memos.splice(i, 1);
                }
            }
        }

        if (j == 0) console.log("The memoTitle '"+old_item.memoTitle.toLowerCase()+"' doesn't exist");
        this.memosByFile[memoFilename] = memos;
        this.writeMemosToFile(memoFilename);
		this.memos = this.mergeMemoFiles();
    },

    displayMemos: function(item, memoFilename){
		this.refreshMemosFromFile(memoFilename);
		var memos = this.memosByFile[memoFilename];

        // Create a temporary array to deal with expected memos
	    var tempMemos = [];
	    for (var i = 0; i < memos.length ; i++ ) {
	        if (memos[i].memoTitle.toLowerCase() == item.memoTitle.toLowerCase()) {
	            tempMemos.push(memos[i]);
	        }
	    }

        var j = 0;

        // If ALL is specified, send the whole array
        if (item.item == 'ALL') {
            j = -1;
            this.sendSocketNotification("DISPLAY", tempMemos);
        }
        // else, find the expected item
        else {
            for (var i = tempMemos.length - 1; i >= 0; i--) {
                    j = j+1;
                    if (j == item.item) this.sendSocketNotification("DISPLAY", tempMemos[i]);
            }
        }
        if (j == 0) console.log("The memoTitle '"+item.memoTitle.toLowerCase()+"' doesn't exist");
    },

	fileExists: function(path){
		if (typeof path !== "string" || path.trim().length === 0) return false;
		try {
			return fs.statSync(path).isFile();
		} catch(e) {
			return false;
		}
	},

	resolveMemoFilename: function(memoTitle){
		if (memoTitle != null && Object.prototype.hasOwnProperty.call(this.memoFilesByTitle, memoTitle)) {
			return this.memoFilesByTitle[memoTitle];
		}
		if (this.defaultMemoFilename != null) return this.defaultMemoFilename;
		if (typeof this.memoFilename === "string" && this.memoFilename.trim().length > 0) return this.memoFilename;
		return null;
	},

	refreshMemosFromFile: function(memoFilename) {
		if (memoFilename == null) {
			this.memos = this.mergeMemoFiles();
			return;
		}

		if (!this.fileExists(memoFilename)) {
			this.memosByFile[memoFilename] = [];
			this.memos = this.mergeMemoFiles();
			return;
		}

		try {
			var content = JSON.parse(fs.readFileSync(memoFilename, 'utf8'));
			this.memosByFile[memoFilename] = Array.isArray(content.memos) ? content.memos : [];
		} catch (e) {
			console.log("Unable to parse memo file '" + memoFilename + "': " + e.message);
			this.memosByFile[memoFilename] = [];
		}

		this.memos = this.mergeMemoFiles();
	},

	mergeMemoFiles: function() {
		var mergedMemos = [];
		for (var memoFilename in this.memosByFile) {
			if (Object.prototype.hasOwnProperty.call(this.memosByFile, memoFilename)) {
				mergedMemos = mergedMemos.concat(this.memosByFile[memoFilename]);
			}
		}
		return mergedMemos;
	},

	writeMemosToFile: function(memoFilename) {
		try {
			fs.writeFileSync(memoFilename, JSON.stringify({"memos": this.memosByFile[memoFilename]}), 'utf8');
		} catch (e) {
			console.log("Unable to write memo file '" + memoFilename + "': " + e.message);
		}
	}
	
});
