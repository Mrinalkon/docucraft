// ============================================================================
// UNIFIED DOCUMENT EDITOR — Single canvas for PDF, Image, and Blank documents
// Replaces both the old Editor page and the Whiteboard page.
// Phase 1-2: Canvas Engine + Object System
// ============================================================================

var UEditor = (function() {
  'use strict';

  // ---- Private state ----
  var canvas = null;
  var ctx = null;
  var container = null;
  var rafId = null;
  var isRunning = false;

  // Camera / Viewport
  var camera = { x: 0, y: 0, zoom: 1 };

  // Document
  var doc = {
    type: 'blank',          // 'pdf' | 'image' | 'blank'
    background: null,       // Image or Canvas element for background
    width: 595,             // Document width (A4 default)
    height: 842,
    pages: 1,
    currentPage: 1,
    name: 'Untitled',
    format: 'PDF',
  };

  // Objects on canvas
  var objects = [];
  var selectedId = null;
  var nextZ = 1;
  var objectIdCounter = 0;

  // Gesture state
  var pointers = new Map();
  var gesture = null; // 'pinch' | 'pan' | 'drag' | 'resize' | 'rotate' | null
  var pinchStart = { dist: 0, zoom: 1 };
  var panStart = { x: 0, y: 0, camX: 0, camY: 0 };
  var dragStart = { x: 0, y: 0, objX: 0, objY: 0 };
  var resizeStart = { corner: null, x: 0, y: 0, objW: 0, objH: 0, objX: 0, objY: 0 };
  var rotateStart = { angle: 0, objRot: 0, cx: 0, cy: 0 };
  var lastTapTime = 0;

  // Tool state
  var currentTool = 'select';
  var toolState = {
    color: '#141413',
    fontSize: 20,
    strokeWidth: 3,
    fontFamily: 'Georgia, serif',
    fill: false,
  };

  // History (undo/redo)
  var history = [];
  var historyIndex = -1;
  var maxHistory = 50;

  // ---- Coordinate transforms ----
  function docToScreen(dx, dy) {
    return {
      x: (dx - camera.x) * camera.zoom,
      y: (dy - camera.y) * camera.zoom
    };
  }

  function screenToDoc(sx, sy) {
    return {
      x: sx / camera.zoom + camera.x,
      y: sy / camera.zoom + camera.y
    };
  }

  // ---- Object creation ----
  function createId() {
    objectIdCounter++;
    return 'obj_' + Date.now() + '_' + objectIdCounter;
  }

  function addObject(type, props) {
    var obj = {
      id: createId(),
      type: type,
      x: props.x || 100,
      y: props.y || 100,
      width: props.width || 200,
      height: props.height || 50,
      rotation: props.rotation || 0,
      zIndex: nextZ++,
      // Type-specific
      text: props.text || '',
      fontSize: props.fontSize || toolState.fontSize,
      fontFamily: props.fontFamily || toolState.fontFamily,
      color: props.color || toolState.color,
      bold: props.bold || false,
      src: props.src || null,        // for images
      imgEl: props.imgEl || null,    // cached Image element
      shape: props.shape || 'rect',  // rect/circle/triangle/line/arrow
      filled: props.filled !== undefined ? props.filled : toolState.fill,
      strokeWidth: props.strokeWidth || toolState.strokeWidth,
      points: props.points || null,  // for drawings
    };
    objects.push(obj);
    selectedId = obj.id;
    pushHistory();
    scheduleRender();
    return obj;
  }

  function deleteObject(id) {
    var idx = objects.findIndex(function(o) { return o.id === id; });
    if (idx >= 0) {
      objects.splice(idx, 1);
      if (selectedId === id) selectedId = null;
      pushHistory();
      scheduleRender();
    }
  }

  function duplicateObject(id) {
    var src = objects.find(function(o) { return o.id === id; });
    if (!src) return;
    var copy = JSON.parse(JSON.stringify(src));
    copy.id = createId();
    copy.x += 20;
    copy.y += 20;
    copy.zIndex = nextZ++;
    if (src.imgEl) copy.imgEl = src.imgEl; // Keep cached element
    objects.push(copy);
    selectedId = copy.id;
    pushHistory();
    scheduleRender();
  }

  function bringToFront(id) {
    var obj = objects.find(function(o) { return o.id === id; });
    if (obj) { obj.zIndex = nextZ++; scheduleRender(); }
  }

  function sendToBack(id) {
    var obj = objects.find(function(o) { return o.id === id; });
    if (obj) { obj.zIndex = 0; objects.forEach(function(o) { if (o !== obj && o.zIndex <= 0) o.zIndex--; }); scheduleRender(); }
  }

  // ---- History (undo/redo) ----
  function snapshot() {
    return JSON.stringify(objects.map(function(o) {
      var c = {};
      for (var k in o) {
        if (k !== 'imgEl') c[k] = o[k];
      }
      return c;
    }));
  }

  function pushHistory() {
    // Remove future states
    history = history.slice(0, historyIndex + 1);
    history.push(snapshot());
    if (history.length > maxHistory) history.shift();
    historyIndex = history.length - 1;
  }

  function undo() {
    if (historyIndex > 0) {
      historyIndex--;
      restoreState(history[historyIndex]);
    }
  }

  function redo() {
    if (historyIndex < history.length - 1) {
      historyIndex++;
      restoreState(history[historyIndex]);
    }
  }

  function restoreState(snap) {
    var arr = JSON.parse(snap);
    // Preserve cached image elements
    var imgMap = {};
    objects.forEach(function(o) { if (o.imgEl) imgMap[o.id] = o.imgEl; });
    objects = arr.map(function(o) {
      if (imgMap[o.id]) o.imgEl = imgMap[o.id];
      else if (o.type === 'image' && o.src && !o.imgEl) {
        loadImgFor(o);
      }
      return o;
    });
    selectedId = null;
    scheduleRender();
  }

  function loadImgFor(obj) {
    var img = new Image();
    img.onload = function() { obj.imgEl = img; scheduleRender(); };
    img.src = obj.src;
  }

  // ---- Hit testing ----
  function getObjectAt(docX, docY) {
    // Sort by zIndex descending (top-most first)
    var sorted = objects.slice().sort(function(a, b) { return b.zIndex - a.zIndex; });
    for (var i = 0; i < sorted.length; i++) {
      var o = sorted[i];
      // Check if point is within object bounds (accounting for rotation)
      var lp = inverseRotate(docX, docY, o);
      if (lp.x >= o.x && lp.x <= o.x + o.width && lp.y >= o.y && lp.y <= o.y + o.height) {
        return o;
      }
    }
    return null;
  }

  function inverseRotate(px, py, obj) {
    if (!obj.rotation) return { x: px, y: py };
    var cx = obj.x + obj.width / 2;
    var cy = obj.y + obj.height / 2;
    var dx = px - cx;
    var dy = py - cy;
    var rad = -obj.rotation * Math.PI / 180;
    var cos = Math.cos(rad);
    var sin = Math.sin(rad);
    return {
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos
    };
  }

  function getSelected() {
    return objects.find(function(o) { return o.id === selectedId; }) || null;
  }

  // ---- Selection handles ----
  function getHandlePositions(obj) {
    var hw = 10 / camera.zoom; // handle size in doc space
    return {
      nw: { x: obj.x, y: obj.y },
      ne: { x: obj.x + obj.width, y: obj.y },
      sw: { x: obj.x, y: obj.y + obj.height },
      se: { x: obj.x + obj.width, y: obj.y + obj.height },
      n:  { x: obj.x + obj.width / 2, y: obj.y },
      s:  { x: obj.x + obj.width / 2, y: obj.y + obj.height },
      w:  { x: obj.x, y: obj.y + obj.height / 2 },
      e:  { x: obj.x + obj.width, y: obj.y + obj.height / 2 },
      rot: { x: obj.x + obj.width / 2, y: obj.y - 30 / camera.zoom },
    };
  }

  function getHandleAt(docX, docY) {
    var sel = getSelected();
    if (!sel) return null;
    var handles = getHandlePositions(sel);
    var tol = 16 / camera.zoom;
    // Check rotation handle first
    if (Math.hypot(docX - handles.rot.x, docY - handles.rot.y) < tol) return 'rot';
    // Check corners
    var corners = ['nw', 'ne', 'sw', 'se'];
    for (var i = 0; i < corners.length; i++) {
      var h = handles[corners[i]];
      if (Math.abs(docX - h.x) < tol && Math.abs(docY - h.y) < tol) return corners[i];
    }
    // Check edges
    var edges = ['n', 's', 'w', 'e'];
    for (var j = 0; j < edges.length; j++) {
      var eh = handles[edges[j]];
      if (Math.abs(docX - eh.x) < tol && Math.abs(docY - eh.y) < tol) return edges[j];
    }
    return null;
  }

  // ---- Rendering ----
  function scheduleRender() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(render);
  }

  function render() {
    if (!ctx || !canvas) return;

    var w = canvas.width;
    var h = canvas.height;
    var dpr = window.devicePixelRatio || 1;

    // Clear
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#e8eaed';
    ctx.fillRect(0, 0, w, h);

    // Apply camera transform
    ctx.setTransform(
      camera.zoom * dpr, 0, 0,
      camera.zoom * dpr,
      -camera.x * camera.zoom * dpr,
      -camera.y * camera.zoom * dpr
    );

    // Draw document background (white page)
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 1 / camera.zoom;
    ctx.fillRect(0, 0, doc.width, doc.height);
    ctx.strokeRect(0, 0, doc.width, doc.height);

    // Draw background content (PDF page or image)
    if (doc.background) {
      try {
        ctx.drawImage(doc.background, 0, 0, doc.width, doc.height);
      } catch (e) { /* background not ready */ }
    }

    // Draw objects (sorted by zIndex)
    var sorted = objects.slice().sort(function(a, b) { return a.zIndex - b.zIndex; });
    sorted.forEach(function(obj) { renderObject(obj); });

    // Draw selection UI
    if (selectedId) {
      var sel = getSelected();
      if (sel) renderSelection(sel);
    }
  }

  function renderObject(obj) {
    ctx.save();

    // Apply rotation around object center
    if (obj.rotation) {
      var cx = obj.x + obj.width / 2;
      var cy = obj.y + obj.height / 2;
      ctx.translate(cx, cy);
      ctx.rotate(obj.rotation * Math.PI / 180);
      ctx.translate(-cx, -cy);
    }

    switch (obj.type) {
      case 'text':
        renderText(obj);
        break;
      case 'image':
        renderImage(obj);
        break;
      case 'shape':
        renderShape(obj);
        break;
      case 'drawing':
        renderDrawing(obj);
        break;
    }

    ctx.restore();
  }

  function renderText(obj) {
    ctx.font = (obj.bold ? '700 ' : '') + obj.fontSize + 'px ' + obj.fontFamily;
    ctx.fillStyle = obj.color;
    ctx.textBaseline = 'top';

    // Word wrap
    var words = (obj.text || '').split(' ');
    var lines = [];
    var currentLine = '';
    var maxWidth = obj.width;

    for (var i = 0; i < words.length; i++) {
      var test = currentLine ? currentLine + ' ' + words[i] : words[i];
      if (ctx.measureText(test).width > maxWidth && currentLine) {
        lines.push(currentLine);
        currentLine = words[i];
      } else {
        currentLine = test;
      }
    }
    if (currentLine) lines.push(currentLine);

    // Auto-height based on lines
    var lineHeight = obj.fontSize * 1.3;
    var newHeight = Math.max(obj.height, lines.length * lineHeight + 8);
    if (newHeight !== obj.height) {
      obj.height = newHeight;
    }

    lines.forEach(function(line, idx) {
      ctx.fillText(line, obj.x + 4, obj.y + 4 + idx * lineHeight);
    });
  }

  function renderImage(obj) {
    if (obj.imgEl && obj.imgEl.complete && obj.imgEl.naturalWidth > 0) {
      try {
        ctx.drawImage(obj.imgEl, obj.x, obj.y, obj.width, obj.height);
      } catch (e) { /* image not ready */ }
    } else if (obj.src) {
      // Try to load
      if (!obj.imgEl) loadImgFor(obj);
      // Draw placeholder
      ctx.fillStyle = '#f1f5f9';
      ctx.fillRect(obj.x, obj.y, obj.width, obj.height);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.strokeRect(obj.x, obj.y, obj.width, obj.height);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '14px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Loading...', obj.x + obj.width / 2, obj.y + obj.height / 2);
      ctx.textAlign = 'left';
    }
  }

  function renderShape(obj) {
    ctx.strokeStyle = obj.color;
    ctx.lineWidth = obj.strokeWidth;
    ctx.fillStyle = obj.filled ? obj.color : 'transparent';

    var x = obj.x, y = obj.y, w = obj.width, h = obj.height;

    switch (obj.shape) {
      case 'rect':
        if (obj.filled) ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
        break;
      case 'circle':
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        if (obj.filled) ctx.fill();
        ctx.stroke();
        break;
      case 'triangle':
        ctx.beginPath();
        ctx.moveTo(x + w / 2, y);
        ctx.lineTo(x + w, y + h);
        ctx.lineTo(x, y + h);
        ctx.closePath();
        if (obj.filled) ctx.fill();
        ctx.stroke();
        break;
      case 'line':
        ctx.beginPath();
        ctx.moveTo(x, y + h / 2);
        ctx.lineTo(x + w, y + h / 2);
        ctx.stroke();
        break;
      case 'arrow':
        var midY = y + h / 2;
        ctx.beginPath();
        ctx.moveTo(x, midY);
        ctx.lineTo(x + w - 12, midY);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x + w, midY);
        ctx.lineTo(x + w - 12, midY - 7);
        ctx.lineTo(x + w - 12, midY + 7);
        ctx.closePath();
        ctx.fillStyle = obj.color;
        ctx.fill();
        break;
    }
  }

  function renderDrawing(obj) {
    if (!obj.points || obj.points.length < 2) return;
    ctx.strokeStyle = obj.color;
    ctx.lineWidth = obj.strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(obj.points[0], obj.points[1]);
    for (var i = 2; i < obj.points.length; i += 2) {
      ctx.lineTo(obj.points[i], obj.points[i + 1]);
    }
    ctx.stroke();
  }

  function renderSelection(obj) {
    var z = camera.zoom;
    ctx.save();

    // Apply same rotation as object
    if (obj.rotation) {
      var cx = obj.x + obj.width / 2;
      var cy = obj.y + obj.height / 2;
      ctx.translate(cx, cy);
      ctx.rotate(obj.rotation * Math.PI / 180);
      ctx.translate(-cx, -cy);
    }

    // Dashed border
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 2 / z;
    ctx.setLineDash([6 / z, 4 / z]);
    ctx.strokeRect(obj.x, obj.y, obj.width, obj.height);
    ctx.setLineDash([]);

    // Corner handles
    var handles = getHandlePositions(obj);
    var hs = 8 / z; // handle size

    // Corner handles (blue squares)
    ctx.fillStyle = '#2563eb';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2 / z;
    ['nw', 'ne', 'sw', 'se'].forEach(function(k) {
      var h = handles[k];
      ctx.fillRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
      ctx.strokeRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
    });

    // Edge handles (smaller)
    ctx.fillStyle = '#93c5fd';
    ['n', 's', 'w', 'e'].forEach(function(k) {
      var h = handles[k];
      ctx.fillRect(h.x - hs / 3, h.y - hs / 3, hs * 2 / 3, hs * 2 / 3);
    });

    // Rotation handle (orange circle above)
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(handles.rot.x, handles.rot.y, 9 / z, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rotation stem
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2 / z;
    ctx.beginPath();
    ctx.moveTo(handles.n.x, handles.n.y);
    ctx.lineTo(handles.rot.x, handles.rot.y);
    ctx.stroke();

    ctx.restore();
  }

  // ---- Gesture handling ----
  function setupGestures() {
    if (!container) return;

    container.addEventListener('touchstart', onTouchStart, { passive: false });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', onTouchEnd, { passive: false });
    container.addEventListener('touchcancel', onTouchEnd, { passive: false });
  }

  function onTouchStart(e) {
    e.preventDefault();
    var rect = canvas.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;

    // Track pointers
    pointers.clear();
    for (var i = 0; i < e.touches.length; i++) {
      var t = e.touches[i];
      var sx = (t.clientX - rect.left) * dpr;
      var sy = (t.clientY - rect.top) * dpr;
      pointers.set(t.identifier, { x: sx, y: sy });
    }

    if (e.touches.length === 2) {
      // PINCH START
      gesture = 'pinch';
      var p0 = pointers.values().next().value;
      var p1 = Array.from(pointers.values())[1];
      pinchStart.dist = Math.hypot(p0.x - p1.x, p0.y - p1.y);
      pinchStart.zoom = camera.zoom;
      if (pinchStart.dist < 10) pinchStart.dist = 10;

    } else if (e.touches.length === 1) {
      var touch = e.touches[0];
      var sx2 = (touch.clientX - rect.left) * dpr;
      var sy2 = (touch.clientY - rect.top) * dpr;
      var docPt = screenToDoc(sx2, sy2);

      // Check for double-tap (reset zoom)
      var now = Date.now();
      if (now - lastTapTime < 300) {
        resetCamera();
        lastTapTime = 0;
        return;
      }
      lastTapTime = now;

      // Check if touching a handle of selected object
      var handle = getHandleAt(docPt.x, docPt.y);
      if (handle) {
        var sel = getSelected();
        if (handle === 'rot') {
          gesture = 'rotate';
          rotateStart.angle = Math.atan2(docPt.y - (sel.y + sel.height / 2), docPt.x - (sel.x + sel.width / 2));
          rotateStart.objRot = sel.rotation || 0;
          rotateStart.cx = sel.x + sel.width / 2;
          rotateStart.cy = sel.y + sel.height / 2;
        } else {
          gesture = 'resize';
          resizeStart.corner = handle;
          resizeStart.x = docPt.x;
          resizeStart.y = docPt.y;
          resizeStart.objW = sel.width;
          resizeStart.objH = sel.height;
          resizeStart.objX = sel.x;
          resizeStart.objY = sel.y;
        }
        return;
      }

      // Check if touching an object
      var hit = getObjectAt(docPt.x, docPt.y);
      if (hit) {
        selectedId = hit.id;
        gesture = 'drag';
        dragStart.x = docPt.x;
        dragStart.y = docPt.y;
        dragStart.objX = hit.x;
        dragStart.objY = hit.y;
        scheduleRender();
        updateToolbarFor(hit);
      } else {
        // Tap on empty space
        selectedId = null;
        scheduleRender();
        updateToolbarFor(null);

        // If zoomed in, start panning
        if (camera.zoom > 1.05) {
          gesture = 'pan';
          panStart.x = sx2;
          panStart.y = sy2;
          panStart.camX = camera.x;
          panStart.camY = camera.y;
        } else {
          gesture = null;
          // Handle tool actions (place text, start drawing, etc.)
          handleToolTap(docPt.x, docPt.y);
        }
      }
    }
  }

  function onTouchMove(e) {
    e.preventDefault();
    var rect = canvas.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;

    if (gesture === 'pinch' && e.touches.length === 2) {
      // PINCH: zoom
      var pts = [];
      for (var i = 0; i < e.touches.length; i++) {
        var t = e.touches[i];
        pts.push({
          x: (t.clientX - rect.left) * dpr,
          y: (t.clientY - rect.top) * dpr
        });
      }
      var dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchStart.dist > 0) {
        var ratio = dist / pinchStart.dist;
        camera.zoom = Math.min(8, Math.max(0.3, pinchStart.zoom * ratio));
        scheduleRender();
      }

    } else if (gesture === 'pan' && e.touches.length === 1) {
      // PAN: move camera
      var touch = e.touches[0];
      var sx = (touch.clientX - rect.left) * dpr;
      var sy = (touch.clientY - rect.top) * dpr;
      camera.x = panStart.camX - (sx - panStart.x) / camera.zoom;
      camera.y = panStart.camY - (sy - panStart.y) / camera.zoom;
      scheduleRender();

    } else if (gesture === 'drag' && e.touches.length === 1) {
      // DRAG: move object
      var touch2 = e.touches[0];
      var sx2 = (touch2.clientX - rect.left) * dpr;
      var sy2 = (touch2.clientY - rect.top) * dpr;
      var docPt = screenToDoc(sx2, sy2);
      var sel = getSelected();
      if (sel) {
        sel.x = dragStart.objX + (docPt.x - dragStart.x);
        sel.y = dragStart.objY + (docPt.y - dragStart.y);
        scheduleRender();
      }

    } else if (gesture === 'resize' && e.touches.length === 1) {
      // RESIZE: adjust object dimensions
      var touch3 = e.touches[0];
      var sx3 = (touch3.clientX - rect.left) * dpr;
      var sy3 = (touch3.clientY - rect.top) * dpr;
      var docPt3 = screenToDoc(sx3, sy3);
      var sel3 = getSelected();
      if (sel3) {
        var dx = docPt3.x - resizeStart.x;
        var dy = docPt3.y - resizeStart.y;
        var corner = resizeStart.corner;

        if (corner === 'se') {
          sel3.width = Math.max(20, resizeStart.objW + dx);
          sel3.height = Math.max(20, resizeStart.objH + dy);
        } else if (corner === 'sw') {
          sel3.width = Math.max(20, resizeStart.objW - dx);
          sel3.height = Math.max(20, resizeStart.objH + dy);
          sel3.x = resizeStart.objX + dx;
        } else if (corner === 'ne') {
          sel3.width = Math.max(20, resizeStart.objW + dx);
          sel3.height = Math.max(20, resizeStart.objH - dy);
          sel3.y = resizeStart.objY + dy;
        } else if (corner === 'nw') {
          sel3.width = Math.max(20, resizeStart.objW - dx);
          sel3.height = Math.max(20, resizeStart.objH - dy);
          sel3.x = resizeStart.objX + dx;
          sel3.y = resizeStart.objY + dy;
        } else if (corner === 'e') {
          sel3.width = Math.max(20, resizeStart.objW + dx);
        } else if (corner === 'w') {
          sel3.width = Math.max(20, resizeStart.objW - dx);
          sel3.x = resizeStart.objX + dx;
        } else if (corner === 's') {
          sel3.height = Math.max(20, resizeStart.objH + dy);
        } else if (corner === 'n') {
          sel3.height = Math.max(20, resizeStart.objH - dy);
          sel3.y = resizeStart.objY + dy;
        }
        scheduleRender();
      }

    } else if (gesture === 'rotate' && e.touches.length === 1) {
      // ROTATE: rotate object
      var touch4 = e.touches[0];
      var sx4 = (touch4.clientX - rect.left) * dpr;
      var sy4 = (touch4.clientY - rect.top) * dpr;
      var docPt4 = screenToDoc(sx4, sy4);
      var sel4 = getSelected();
      if (sel4) {
        var ang = Math.atan2(docPt4.y - rotateStart.cy, docPt4.x - rotateStart.cx);
        var delta = (ang - rotateStart.angle) * 180 / Math.PI;
        sel4.rotation = Math.round(rotateStart.objRot + delta);
        scheduleRender();
      }

    } else if (currentTool === 'draw' && e.touches.length === 1) {
      // DRAWING: add points to current drawing
      var touch5 = e.touches[0];
      var sx5 = (touch5.clientX - rect.left) * dpr;
      var sy5 = (touch5.clientY - rect.top) * dpr;
      var docPt5 = screenToDoc(sx5, sy5);
      if (window.__currentDrawing) {
        window.__currentDrawing.points.push(docPt5.x, docPt5.y);
        // Update bounds
        var d = window.__currentDrawing;
        var minX = Math.min.apply(null, d.points.filter(function(_, i) { return i % 2 === 0; }));
        var minY = Math.min.apply(null, d.points.filter(function(_, i) { return i % 2 === 1; }));
        var maxX = Math.max.apply(null, d.points.filter(function(_, i) { return i % 2 === 0; }));
        var maxY = Math.max.apply(null, d.points.filter(function(_, i) { return i % 2 === 1; }));
        d.x = minX; d.y = minY;
        d.width = maxX - minX; d.height = maxY - minY;
        scheduleRender();
      }
    }
  }

  function onTouchEnd(e) {
    e.preventDefault();

    if (gesture === 'pinch' && e.touches.length < 2) {
      gesture = null;
      // Snap back if zoomed out too far
      if (camera.zoom < 0.5) {
        animateZoom(1);
      }
    }

    if (gesture === 'drag' || gesture === 'resize' || gesture === 'rotate') {
      pushHistory();
    }

    if (currentTool === 'draw' && window.__currentDrawing) {
      // Finish drawing
      if (window.__currentDrawing.points.length >= 4) {
        pushHistory();
      } else {
        // Remove tiny accidental marks
        var idx = objects.indexOf(window.__currentDrawing);
        if (idx >= 0) objects.splice(idx, 1);
      }
      window.__currentDrawing = null;
    }

    if (e.touches.length === 0) {
      gesture = null;
    }

    // If one finger remains after pinch, switch to pan
    if (e.touches.length === 1 && camera.zoom > 1.05) {
      var rect = canvas.getBoundingClientRect();
      var dpr = window.devicePixelRatio || 1;
      var t = e.touches[0];
      gesture = 'pan';
      panStart.x = (t.clientX - rect.left) * dpr;
      panStart.y = (t.clientY - rect.top) * dpr;
      panStart.camX = camera.x;
      panStart.camY = camera.y;
    }
  }

  // ---- Tool handling ----
  function handleToolTap(docX, docY) {
    switch (currentTool) {
      case 'text':
        var obj = addObject('text', {
          x: docX, y: docY,
          width: 200, height: 36,
          text: 'Double-tap to edit',
        });
        // Trigger text editing via prompt
        setTimeout(function() {
          editText(obj.id);
        }, 100);
        break;

      case 'shape':
        addObject('shape', {
          x: docX - 50, y: docY - 40,
          width: 100, height: 80,
          shape: toolState.shape || 'rect',
          filled: toolState.fill,
        });
        break;

      case 'draw':
        // Start a new drawing
        window.__currentDrawing = addObject('drawing', {
          x: docX, y: docY,
          width: 1, height: 1,
          points: [docX, docY],
        });
        selectedId = null; // Don't show selection while drawing
        break;

      case 'image':
        // Trigger image picker
        if (window.__ueInsertImage) window.__ueInsertImage();
        break;
    }
  }

  function editText(id) {
    var obj = objects.find(function(o) { return o.id === id; });
    if (!obj) return;

    // Use a simple prompt for now (will replace with proper dialog)
    var newText = prompt('Edit text:', obj.text);
    if (newText !== null && newText.trim()) {
      obj.text = newText.trim();
      pushHistory();
      scheduleRender();
    }
  }

  // ---- Camera controls ----
  function resetCamera() {
    animateZoom(1);
    camera.x = 0;
    camera.y = 0;
    scheduleRender();
  }

  function animateZoom(target) {
    var start = camera.zoom;
    var startTime = performance.now();
    var duration = 200;

    function step(now) {
      var t = Math.min(1, (now - startTime) / duration);
      var eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
      camera.zoom = start + (target - start) * eased;
      scheduleRender();
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function fitToScreen() {
    if (!container || !canvas) return;
    var cw = container.clientWidth;
    var ch = container.clientHeight;
    if (cw > 0 && doc.width > 0) {
      camera.zoom = Math.min(cw / doc.width, ch / doc.height) * 0.95;
      camera.x = 0;
      camera.y = 0;
      scheduleRender();
    }
  }

  // ---- File loading ----
  function loadPDF(pdfBytes, name) {
    doc.type = 'pdf';
    doc.name = name || 'Document.pdf';
    doc.format = 'PDF';

    if (window.pdfjsLib) {
      var loadingTask = window.pdfjsLib.getDocument({ data: pdfBytes.slice(0) });
      loadingTask.promise.then(function(pdf) {
        doc.pages = pdf.numPages;
        doc.currentPage = 1;
        return pdf.getPage(1);
      }).then(function(page) {
        var viewport = page.getViewport({ scale: 2 });
        var offCanvas = document.createElement('canvas');
        offCanvas.width = viewport.width;
        offCanvas.height = viewport.height;
        var offCtx = offCanvas.getContext('2d');
        return page.render({ canvasContext: offCtx, viewport: viewport }).promise.then(function() {
          doc.background = offCanvas;
          doc.width = viewport.width / 2;
          doc.height = viewport.height / 2;
          fitToScreen();
          scheduleRender();
        });
      }).catch(function(err) {
        console.warn('PDF load error:', err);
      });
    }
  }

  function loadImage(src, name) {
    doc.type = 'image';
    doc.name = name || 'Image';
    doc.format = (name || '').split('.').pop().toUpperCase() || 'IMG';

    var img = new Image();
    img.onload = function() {
      doc.background = img;
      doc.width = img.naturalWidth;
      doc.height = img.naturalHeight;
      fitToScreen();
      scheduleRender();
    };
    img.src = src;
  }

  function loadBlank(pageType) {
    doc.type = 'blank';
    doc.name = 'Untitled';
    doc.format = 'BLANK';
    doc.background = null;

    if (pageType === 'a4') {
      doc.width = 595; doc.height = 842;
    } else if (pageType === 'letter') {
      doc.width = 612; doc.height = 792;
    } else if (pageType === 'square') {
      doc.width = 600; doc.height = 600;
    } else {
      doc.width = 595; doc.height = 842;
    }
    fitToScreen();
    scheduleRender();
  }

  // ---- Export ----
  function exportToImage(mime, quality) {
    var offCanvas = document.createElement('canvas');
    offCanvas.width = doc.width * 2;
    offCanvas.height = doc.height * 2;
    var offCtx = offCanvas.getContext('2d');
    offCtx.scale(2, 2);

    // White background
    offCtx.fillStyle = '#ffffff';
    offCtx.fillRect(0, 0, doc.width, doc.height);

    // Draw background
    if (doc.background) {
      try { offCtx.drawImage(doc.background, 0, 0, doc.width, doc.height); } catch(e) {}
    }

    // Draw objects
    var sorted = objects.slice().sort(function(a, b) { return a.zIndex - b.zIndex; });
    sorted.forEach(function(obj) {
      // Reuse renderObject but on the offscreen context
      var oldCtx = ctx;
      ctx = offCtx;
      renderObject(obj);
      ctx = oldCtx;
    });

    return offCanvas.toDataURL(mime || 'image/jpeg', quality || 0.92);
  }

  async function exportToPDF() {
    if (!window.PDFLib) return null;
    var { PDFDocument } = PDFLib;
    var pdfDoc = await PDFDocument.create();
    var page = pdfDoc.addPage([doc.width, doc.height]);

    // Render everything to image first
    var dataUrl = exportToImage('image/jpeg', 0.95);
    var jpgImage = await pdfDoc.embedJpg(dataUrl);
    page.drawImage(jpgImage, { x: 0, y: 0, width: doc.width, height: doc.height });

    var bytes = await pdfDoc.save();
    return bytes;
  }

  // ---- Toolbar integration ----
  function updateToolbarFor(obj) {
    // This will be connected to the DOM toolbar
    if (window.__ueToolbarUpdate) {
      window.__ueToolbarUpdate(obj, currentTool);
    }
  }

  function setTool(tool) {
    currentTool = tool;
    selectedId = null;
    if (tool === 'select') {
      // No special setup
    }
    updateToolbarFor(null);
    scheduleRender();
  }

  function setToolState(key, value) {
    toolState[key] = value;
  }

  // ---- Resize handling ----
  function resize() {
    if (!container || !canvas) return;
    var dpr = window.devicePixelRatio || 1;
    var w = container.clientWidth;
    var h = container.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    scheduleRender();
  }

  // ---- Initialize ----
  function init(containerEl) {
    container = containerEl;
    if (!container) return false;

    // Create canvas if not exists
    canvas = container.querySelector('canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.style.touchAction = 'none';
      canvas.style.display = 'block';
      container.appendChild(canvas);
    }
    ctx = canvas.getContext('2d');

    setupGestures();
    resize();

    // Initial fit
    setTimeout(fitToScreen, 100);

    // Handle window resize
    window.addEventListener('resize', function() {
      setTimeout(resize, 100);
    });

    isRunning = true;
    return true;
  }

  function destroy() {
    isRunning = false;
    if (rafId) cancelAnimationFrame(rafId);
    if (container) {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
    }
    objects = [];
    selectedId = null;
    history = [];
    historyIndex = -1;
  }

  // ---- Public API ----
  return {
    init: init,
    destroy: destroy,
    // Document
    loadPDF: loadPDF,
    loadImage: loadImage,
    loadBlank: loadBlank,
    // Objects
    addObject: addObject,
    deleteObject: deleteObject,
    duplicateObject: duplicateObject,
    bringToFront: bringToFront,
    sendToBack: sendToBack,
    editText: editText,
    getSelected: getSelected,
    getObjects: function() { return objects; },
    // Tools
    setTool: setTool,
    setToolState: setToolState,
    getTool: function() { return currentTool; },
    // Camera
    resetCamera: resetCamera,
    fitToScreen: fitToScreen,
    getZoom: function() { return camera.zoom; },
    // History
    undo: undo,
    redo: redo,
    canUndo: function() { return historyIndex > 0; },
    canRedo: function() { return historyIndex < history.length - 1; },
    // Export
    exportToImage: exportToImage,
    exportToPDF: exportToPDF,
    // State
    getDocInfo: function() { return { type: doc.type, name: doc.name, format: doc.format, pages: doc.pages, currentPage: doc.currentPage }; },
  };
})();
