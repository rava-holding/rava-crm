import { T } from "@/lib/invoice/tokens";
import { invoiceFontFaces } from "@/lib/invoice/fonts";

export function invoiceStyles() {
  return `${invoiceFontFaces()}
@page{size:A4 landscape;margin:10mm 12mm;}
*{box-sizing:border-box;}
body{font-family:"Vazirmatn",sans-serif;color:${T.text};font-size:11.5px;line-height:1.55;margin:0;background:${T.background};-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.ltr{direction:ltr;unicode-bidi:isolate;display:inline-block;}
header{display:flex;justify-content:space-between;align-items:center;padding-bottom:8px;border-bottom:2px solid ${T.primary};break-inside:avoid;}
header img{height:34px;}
header .title{flex:1;text-align:center;padding:0 12px;}
h1{font-size:20px;font-weight:700;color:${T.primary};margin:0;line-height:1.3;}
.sub{font-size:11px;color:${T.textMuted};margin-top:2px;}
.meta{font-size:11px;line-height:1.85;min-width:168px;text-align:left;}
.meta b{color:${T.primary};font-weight:600;}
table{width:100%;border-collapse:collapse;}
.box{margin-top:8px;border:1px solid ${T.border};break-inside:avoid;}
.box th.band{background:${T.primary};color:${T.onPrimary};font-weight:600;text-align:center;padding:4px 8px;font-size:11px;}
.box td{padding:4px 10px;border-top:1px solid ${T.border};vertical-align:top;font-weight:400;}
.k{color:${T.textMuted};font-weight:400;}
.items{margin-top:8px;font-size:11.2px;}
.items thead{display:table-header-group;}
.items th{background:${T.tableHeader};color:${T.primary};font-weight:600;border:1px solid ${T.border};padding:5px;text-align:center;line-height:1.35;}
.items td{border:1px solid ${T.border};padding:6px 7px;text-align:center;vertical-align:middle;}
.items td.desc{text-align:right;font-weight:400;}
.items td.n{white-space:nowrap;font-variant-numeric:tabular-nums;font-weight:500;}
.items td.lbl{text-align:right;font-weight:600;}
.items tbody tr{break-inside:avoid;}
.items tr.sum td{background:${T.surface2};font-weight:600;}
.items tr.minus td{color:${T.danger};font-weight:500;}
.items tr.total td{background:${T.tableHeader};color:${T.primary};font-weight:700;font-size:13px;}
.words{margin:6px 0 0;break-inside:avoid;font-weight:400;}
.words b{color:${T.primary};font-weight:700;}
.bottom{display:flex;gap:10px;margin-top:8px;break-inside:avoid;}
.bottom>div{border:1px solid ${T.border};padding:6px 10px;}
.notes{flex:1.6;font-size:10.6px;font-weight:400;}
.notes ul{margin:0;padding:0 14px 0 0;}
.pay{flex:1;background:${T.tableHeader};border-color:${T.tableHeader}!important;}
.pay td{padding:2px 0;font-weight:400;}
.pay td:first-child{color:${T.textMuted};width:34%;font-weight:500;}
.h{font-weight:700;color:${T.accent};margin-bottom:4px;font-size:11px;}
.sign{display:flex;justify-content:space-around;margin-top:24px;padding-top:8px;color:${T.textMuted};break-inside:avoid;}
.sign>div{min-width:40%;text-align:center;padding-top:48px;border-top:1px solid ${T.border};font-weight:500;}
.stamp{position:fixed;top:38%;left:0;right:0;text-align:center;font-size:110px;font-weight:800;color:${T.danger};opacity:.08;transform:rotate(-12deg);pointer-events:none;}`;
}