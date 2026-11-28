// Japanese UI copy for the zudo-case current-assembly viewers.
// Adapted from zzmod static/zudo-viewers/viewer-locale.js + case/viewer-copy.js
// (see PROVENANCE.md). Only the Japanese strings the current viewers use are kept;
// donor size/rail-method/acrylic strings are omitted because those options do not
// exist for the current cases.

export function viewerLocale() {
  return 'ja';
}

const COPY = Object.freeze({
  appearance: '色と背景',
  assembled: '組み立て',
  backdrop: '背景',
  panelColors: '印刷パネルの色',
  railColors: 'レール本体の色',
  colorReference: '色は画面上の参考表示です。モデルの形状・数量・ダウンロードデータは変わりません。',
  black: '黒',
  white: '白',
  canvasLabel: '立体モデル。ドラッグで回転、ホイールまたは2本指で拡大縮小。部品をクリックすると名前を表示します。',
  depth: '奥行',
  height: '高さ',
  width: '幅',
  dimensions: '寸法線',
  toggleDimensions: '寸法線の表示を切り替える',
  dimensionsHelp: '右の定規ボタンで、組み立て時の外形寸法（mm）を表示します。値は現行モデルの形状データから求めた参考値です。',
  dimensionsPause: '分解・蓋の移動中は寸法線を一時停止しています。数値は組み立て時の外形です。',
  showGeometry: '寸法を表示する部品を表示してください。',
  referenceDimensions: 'モデルの参考寸法',
  referenceDimensionsNote: '現行モデルの形状データから測定。実物の検証値ではありません。',
  bodyDimensions: '本体の外形',
  lidDimensions: '蓋の外形',
  closedDimensions: '蓋を閉じた外形',
  standDimensions: 'スタンドの外形',
  exploded: '分解',
  explodeParts: '部品を離す',
  displaySettings: '表示設定',
  fullscreen: '全画面で表示',
  fullscreenError: '全画面表示を開始できませんでした',
  isoView: '斜め',
  frontView: '正面',
  sideView: '側面',
  backView: '背面',
  topView: '上面',
  view: '視点',
  viewSection: '見え方',
  loading: '読み込み中',
  loadingModel: '現行モデルを読み込んでいます…',
  parts: '表示する部品',
  showAll: 'すべて表示',
  reset: '視点をリセット',
  retry: 'もう一度読み込む',
  rotateHint: 'ドラッグで回転',
  zoomHint: 'ホイール・2本指で拡大縮小',
  zoomIn: '拡大',
  zoomOut: '縮小',
  viewerUnavailable: '3Dを表示できません',
  modelLoadError: '現行モデルのデータを読み込めませんでした。',
  timeoutError: '現行モデルの読み込みに時間がかかりすぎました。',
  webglUnavailable: 'この環境では3Dを表示できません。WebGLが有効なブラウザーでお試しください。',
  webglContextLost: '3D表示が中断されました。もう一度読み込んでください。',
  lidSection: '蓋',
  lidClosed: '蓋を閉じる',
  lidOpen: '蓋を外す',
  lidExploded: '分解表示',
  lidLift: '蓋を持ち上げる（表示のみ）',
  lidStateClosed: '蓋を閉じた状態',
  lidStateOpen: '蓋を外した状態',
  lidStateExploded: '分解表示',
  standToggle: 'スタンドを表示',
  noVisibleParts: '表示中の部品はありません',
  selection: '選択した部品',
  selectionEmpty: '部品をクリックすると、名前・材料・IDを表示します。',
  selectionName: '名前',
  selectionMaterial: '材料・扱い',
  selectionId: 'ID',
  selectionCategory: '分類',
  clearSelection: '選択を解除',
  partCount: '部品',
  modelDetails: 'モデルの情報',
  notApproved: '製造承認はありません（production_approved: false）。画面表示は物理的な検証ではありません。',
  displayOnly: '背景・色・視点・表示/非表示・分解・蓋の移動は表示だけの設定で、形状データや数量は変わりません。',
  hardwareGroup: '金具',
});

export function text(key) {
  const value = COPY[key];
  return typeof value === 'string' ? value : key;
}

export function createViewerText() {
  return text;
}
