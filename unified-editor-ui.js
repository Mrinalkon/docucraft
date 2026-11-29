// ============================================================================
// UNIFIED EDITOR — UI Integration (toolbar, file loading, routing)
// Connects the UEditor engine to the app's DOM
// ============================================================================

(function() {
  'use strict';

  var toolbarVisible = false;
  var lastSelected = null;

  // ---- Create the unified editor page HTML ----
  function createEditorPage() {
    var existing = document.getElementById('tab-unified-editor');
    if (existing) return;

    var pane = document.createElement('section');
    pane.className = 'tab-pane';
    pane.id = 'tab-unified-editor';
    pane.innerHTML = [
      '<div class="ue-wrapper">',
      '  <div class="ue-toolbar">',
      '    <div class="ue-toolbar-row ue-top-row">',
      '      <button class="ue-btn" onclick="ueNewDoc()" title="New">&#128193;</button>',
      '      <button class="ue-btn" onclick="ueUndo()" title="Undo">&#8630;</button>',
      '      <button class="ue-btn" onclick="ueRedo()" title="Redo">&#8631;</button>',
      '      <span class="ue-zoom-label" id="ueZoomLabel">100%</span>',
      '      <button class="ue-btn" onclick="ueFitScreen()" title="Fit">&#2686;</button>',
      '      <button class="ue-btn ue-primary" onclick="ueExport()">Export</button>',
      '    </div>',
      '  </div>',
      '  <div class="ue-canvas-container" id="ueCanvasContainer">',
      '    <!-- Canvas is created by UEditor engine -->',
      '  </div>',
      '  <div class="ue-toolbar ue-bottom">',
      '    <div class="ue-toolbar-row ue-tools-row" id="ueToolsRow">',
      '      <button class="ue-tool-btn active" data-ue-tool="select" onclick="ueSetTool(\'select\')" title="Select">',
      '        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 3l7 17 2.5-6.5L20 11z"/></svg>',
      '      </button>',
      '      <button class="ue-tool-btn" data-ue-tool="text" onclick="ueSetTool(\'text\')" title="Text">',
      '        <span style="font-weight:900;font-size:16px;">T</span>',
      '      </button>',
      '      <button class="ue-tool-btn" data-ue-tool="shape" onclick="ueShowShapes()" title="Shapes">',
      '        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/></svg>',
      '      </button>',
      '      <button class="ue-tool-btn" data-ue-tool="draw" onclick="ueSetTool(\'draw\')" title="Draw">',
      '        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3l4 4L8 20l-5 1 1-5z"/></svg>',
      '      </button>',
      '      <button class="ue-tool-btn" onclick="ueInsertImage()" title="Insert Image">',
      '        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>',
      '      </button>',
      '      <button class="ue-tool-btn" onclick="ueInsertFromVault()" title="From Vault">',
      '        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/></svg>',
      '      </button>',
      '      <button class="ue-tool-btn" onclick="ueShowColors()" title="Colors">',
      '        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="13.5" cy="6.5" r="2.5"/><circle cx="19" cy="13" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="10" cy="19" r="2.5"/></svg>',
      '      </button>',
      '      <button class="ue-tool-btn" onclick="ueSign()" title="Sign">',
      '        <span style="font-size:16px;">✍</span>',
      '      </button>',
      '    </div>',
      '    <div class="ue-toolbar-row ue-context-row" id="ueContextRow" style="display:none;">',
      '      <!-- Contextual tools appear here when object is selected -->',
      '    </div>',
      '  </div>',
      '  <div class="ue-shapes-flyout" id="ueShapesFlyout" style="display:none;">',
      '    <button onclick="ueSetShape(\'rect\')">&#9633; Rect</button>',
      '    <button onclick="ueSetShape(\'circle\')">&#9711; Circle</button>',
      '    <button onclick="ueSetShape(\'triangle\')">&#9651; Triangle</button>',
      '    <button onclick="ueSetShape(\'line\')">&#8213; Line</button>',
      '    <button onclick="ueSetShape(\'arrow\')">&#8594; Arrow</button>',
      '    <button class="ue-fill-toggle" id="ueFillToggle" onclick="ueToggleFill()">Fill: Off</button>',
      '  </div>',
      '  <div class="ue-colors-panel" id="ueColorsPanel" style="display:none;">',
      '    <div class="ue-colors-grid" id="ueColorsGrid"></div>',
      '    <div class="ue-custom-color-row">',
      '      <input type="color" id="ueCustomColor" value="#141413" onchange="ueSetCustomColor(this.value)">',
      '      <span style="font-size:10px;font-weight:700;color:#64748b;">CUSTOM</span>',
      '    </div>',
      '  </div>',
      '  <div class="ue-format-badge" id="ueFormatBadge" style="display:none;"></div>',
      '  <input type="file" id="ueImageInput" accept="image/*" style="display:none" onchange="ueImageSelected(event)">',
      '</div>'
    ].join('');

    // Insert after tab-editor
    var editorPane = document.getElementById('tab-editor');
    if (editorPane && editorPane.parentNode) {
      editorPane.parentNode.insertBefore(pane, editorPane.nextSibling);
    } else {
      document.querySelector('.app-content, main').appendChild(pane);
    }
  }

  // ---- Global functions for toolbar buttons ----

  window.ueSetTool = function(tool) {
    UEditor.setTool(tool);
    document.querySelectorAll('.ue-tool-btn').forEach(function(btn) {
      btn.classList.toggle('active', btn.getAttribute('data-ue-tool') === tool);
    });
    // Hide flyouts
    var sf = document.getElementById('ueShapesFlyout');
    var cp = document.getElementById('ueColorsPanel');
    if (sf) sf.style.display = 'none';
    if (cp) cp.style.display = 'none';
  };

  window.ueShowShapes = function() {
    var flyout = document.getElementById('ueShapesFlyout');
    if (!flyout) return;
    flyout.style.display = flyout.style.display === 'none' ? 'flex' : 'none';
    var cp = document.getElementById('ueColorsPanel');
    if (cp) cp.style.display = 'none';
  };

  window.ueSetShape = function(shape) {
    UEditor.setToolState('shape', shape);
    UEditor.setTool('shape');
    document.getElementById('ueShapesFlyout').style.display = 'none';
    document.querySelectorAll('.ue-tool-btn').forEach(function(btn) {
      btn.classList.toggle('active', btn.getAttribute('data-ue-tool') === 'shape');
    });
  };

  window.ueToggleFill = function() {
    var current = UEditor.setToolState.bind(null);
    // Toggle fill state
    var fillBtn = document.getElementById('ueFillToggle');
    var isFilled = fillBtn.textContent.includes('On');
    UEditor.setToolState('fill', !isFilled);
    fillBtn.textContent = 'Fill: ' + (!isFilled ? 'On' : 'Off');
    fillBtn.classList.toggle('active', !isFilled);
  };

  window.ueShowColors = function() {
    var panel = document.getElementById('ueColorsPanel');
    if (!panel) return;
    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    var sf = document.getElementById('ueShapesFlyout');
    if (sf) sf.style.display = 'none';
    if (panel.style.display !== 'none' && !panel.dataset.colorsBuilt) {
      buildColorGrid();
      panel.dataset.colorsBuilt = 'true';
    }
  };

  function buildColorGrid() {
    var colors = [
      '#141413', '#ffffff', '#dc2626', '#ea580c', '#f59e0b', '#facc15',
      '#a3e635', '#16a34a', '#0f766e', '#06b6d4', '#2563eb', '#7c3aed',
      '#a855f7', '#db2777', '#f472b6', '#78716c', '#94a3b8', '#1e293b'
    ];
    var grid = document.getElementById('ueColorsGrid');
    if (!grid) return;
    grid.innerHTML = colors.map(function(c) {
      return '<button class="ue-color-swatch" style="background:' + c + '" onclick="ueSetColor(\'' + c + '\')"></button>';
    }).join('');
  }

  window.ueSetColor = function(color) {
    UEditor.setToolState('color', color);
    var sel = UEditor.getSelected();
    if (sel) {
      sel.color = color;
      UEditor.scheduleRender();
    }
  };

  window.ueSetCustomColor = function(color) {
    ueSetColor(color);
  };

  window.ueInsertImage = function() {
    var input = document.getElementById('ueImageInput');
    if (input) {
      input.value = '';
      input.click();
    }
  };

  window.__ueInsertImage = window.ueInsertImage;

  window.ueImageSelected = function(event) {
    var file = event.target.files && event.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function(e) {
      var dataUrl = e.target.result;
      // Get image dimensions and place at center
      var img = new Image();
      img.onload = function() {
        var maxW = 300;
        var maxH = 300;
        var w = img.naturalWidth;
        var h = img.naturalHeight;
        if (w > maxW) { h = h * (maxW / w); w = maxW; }
        if (h > maxH) { w = w * (maxH / h); h = maxH; }
        // Place at center of visible area
        var docInfo = UEditor.getDocInfo();
        UEditor.addObject('image', {
          x: (docInfo.width || 400) / 2 - w / 2,
          y: (docInfo.height || 500) / 2 - h / 2,
          width: w, height: h,
          src: dataUrl,
          imgEl: img,
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  window.ueInsertFromVault = function() {
    // Show vault files for insertion
    if (typeof showToast === 'function') showToast('Select a vault file...');
    if (typeof switchTab === 'function') {
      switchTab('files');
    }
  };

  window.ueSign = function() {
    if (typeof showToast === 'function') showToast('Sign feature coming to unified editor');
  };

  window.ueNewDoc = function() {
    if (typeof showToast === 'function') showToast('New document');
    UEditor.loadBlank('a4');
  };

  window.ueUndo = function() { UEditor.undo(); };
  window.ueRedo = function() { UEditor.redo(); };
  window.ueFitScreen = function() { UEditor.fitToScreen(); };

  window.ueExport = async function() {
    try {
      var mime = 'application/pdf';
      var bytes = await UEditor.exportToPDF();
      if (bytes && bytes.length > 0) {
        var b64 = btoa(String.fromCharCode.apply(null, new Uint8Array(bytes)));
        if (typeof saveAnyFileBytes === 'function') {
          await saveAnyFileBytes(new Uint8Array(bytes), 'Edited_Document.pdf', 'application/pdf');
          if (typeof showToast === 'function') showToast('Exported as PDF');
        }
      }
    } catch (e) {
      if (typeof showToast === 'function') showToast('Export failed: ' + e.message);
    }
  };

  // ---- Toolbar context updates ----
  window.__ueToolbarUpdate = function(obj, tool) {
    var contextRow = document.getElementById('ueContextRow');
    if (!contextRow) return;

    if (obj) {
      contextRow.style.display = 'flex';
      contextRow.innerHTML = [
        '<button class="ue-btn ue-danger" onclick="ueDeleteSelected()">&#10005;</button>',
        '<button class="ue-btn" onclick="ueDuplicateSelected()">&#10697;</button>',
        '<button class="ue-btn" onclick="ueBringFront()">&#8593; Front</button>',
        '<button class="ue-btn" onclick="ueSendBack()">&#8595; Back</button>',
        obj.type === 'text' ? '<button class="ue-btn" onclick="ueEditText()">&#9998; Edit</button>' : '',
      ].join('');
    } else {
      contextRow.style.display = 'none';
    }

    // Update zoom label
    var zoomLabel = document.getElementById('ueZoomLabel');
    if (zoomLabel) {
      zoomLabel.textContent = Math.round(UEditor.getZoom() * 100) + '%';
    }
  };

  window.ueDeleteSelected = function() {
    var sel = UEditor.getSelected();
    if (sel) UEditor.deleteObject(sel.id);
  };

  window.ueDuplicateSelected = function() {
    var sel = UEditor.getSelected();
    if (sel) UEditor.duplicateObject(sel.id);
  };

  window.ueBringFront = function() {
    var sel = UEditor.getSelected();
    if (sel) UEditor.bringToFront(sel.id);
  };

  window.ueSendBack = function() {
    var sel = UEditor.getSelected();
    if (sel) UEditor.sendToBack(sel.id);
  };

  window.ueEditText = function() {
    var sel = UEditor.getSelected();
    if (sel && sel.type === 'text') UEditor.editText(sel.id);
  };

  // ---- Format badge ----
  function updateFormatBadge() {
    var badge = document.getElementById('ueFormatBadge');
    if (!badge) return;
    var info = UEditor.getDocInfo();
    if (info.format && info.format !== 'BLANK') {
      badge.textContent = info.format;
      badge.style.display = 'block';
      // Color based on format
      var colors = {
        'PDF': ['#fee2e2', '#991b1b'],
        'JPG': ['#fef3c7', '#92400e'],
        'JPEG': ['#fef3c7', '#92400e'],
        'PNG': ['#d1fae5', '#065f46'],
      };
      var c = colors[info.format] || ['#e2e8f0', '#475569'];
      badge.style.background = c[0];
      badge.style.color = c[1];
    } else {
      badge.style.display = 'none';
    }
  }

  // ---- File open routing ----
  window.ueOpenFile = function(base64, name) {
    if (!base64) return;
    var ext = (name || '').split('.').pop().toLowerCase();

    if (ext === 'pdf') {
      var bin = atob(base64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      UEditor.loadPDF(bytes.buffer, name);
    } else if (['jpg', 'jpeg', 'png', 'webp', 'gif'].indexOf(ext) >= 0) {
      var dataUrl = 'data:image/' + (ext === 'jpg' ? 'jpeg' : ext) + ';base64,' + base64;
      UEditor.loadImage(dataUrl, name);
    }
    updateFormatBadge();
  };

  // ---- Initialize when tab is shown ----
  var originalSwitchTab = window.switchTab;
  if (originalSwitchTab) {
    window.switchTab = function(tab) {
      var result = originalSwitchTab.apply(this, arguments);
      if (tab === 'unified-editor' || tab === 'editor' || tab === 'whiteboard') {
        // Redirect to unified editor
        setTimeout(function() {
          var pane = document.getElementById('tab-unified-editor');
          if (pane && !UEditor.getDocInfo().type) {
            UEditor.loadBlank('a4');
          }
          updateFormatBadge();
          window.__ueToolbarUpdate(null, UEditor.getTool());
        }, 300);
      }
      return result;
    };
  }

  // ---- Auto-init on DOM ready ----
  function autoInit() {
    createEditorPage();
    var container = document.getElementById('ueCanvasContainer');
    if (container) {
      UEditor.init(container);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoInit);
  } else {
    autoInit();
  }

})();


// ---- ROUTE: when Editor tab is clicked, show unified editor ----
(function(){
  // Hide the old editor content and show unified editor when Editor tab is active
  function showUnifiedEditor() {
    var oldEditor = document.getElementById('tab-editor');
    var unified = document.getElementById('tab-unified-editor');
    if (!oldEditor || !unified) return;

    // Move unified editor content INTO the old editor tab
    // This way the bottom navigation "Editor" button shows the unified editor
    var wrapper = unified.querySelector('.ue-wrapper');
    if (wrapper && !oldEditor.querySelector('.ue-wrapper')) {
      oldEditor.appendChild(wrapper);
    }

    // Hide the old editor's original content (but keep it for reference)
    var oldContent = oldEditor.querySelectorAll(':scope > *:not(.ue-wrapper)');
    oldContent.forEach(function(el) { el.style.display = 'none'; });

    // Make sure unified editor is visible
    wrapper.style.display = 'flex';
    wrapper.style.flex = '1';
    wrapper.style.height = '100%';

    // Initialize if not already
    var container = document.getElementById('ueCanvasContainer');
    if (container && UEditor && typeof UEditor.getZoom === 'function') {
      // Already initialized, just resize
      setTimeout(function() {
        window.dispatchEvent(new Event('resize'));
      }, 100);
    }
  }

  // Run whenever Editor tab is activated
  var origSwitch = window.switchTab;
  if (origSwitch) {
    window.switchTab = function(tab) {
      var result = origSwitch.apply(this, arguments);
      if (tab === 'editor') {
        setTimeout(showUnifiedEditor, 200);
      }
      return result;
    };
  }

  // Also run on initial load
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function() {
      setTimeout(showUnifiedEditor, 500);
    });
  } else {
    setTimeout(showUnifiedEditor, 500);
  }
})();
