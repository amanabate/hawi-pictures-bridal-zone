import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export interface PDFColumn {
  header: string;
  key: string;
  width?: number | 'auto';
}

export interface PDFExportOptions {
  title: string;
  subtitle?: string;
  columns: PDFColumn[];
  data: Record<string, any>[];
  filename?: string;
  orientation?: 'portrait' | 'landscape';
  headerColor?: [number, number, number]; // RGB
  footerText?: string;
}

/**
 * Export table data to PDF with Hawi Pictures & Bridal Zone branding
 */
export function exportTableToPDF(options: PDFExportOptions): void {
  const {
    title,
    subtitle,
    columns,
    data,
    filename = `hawi_export_${new Date().toISOString().slice(0, 10)}.pdf`,
    orientation = 'portrait',
    headerColor = [184, 134, 11], // Gold color
    footerText
  } = options;

  // Create new PDF document
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  
  // Add branding header
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(184, 134, 11); // Gold
  doc.text('Hawi Pictures & Bridal Zone', pageWidth / 2, 15, { align: 'center' });
  
  // Add title
  doc.setFontSize(14);
  doc.setTextColor(0, 0, 0);
  doc.text(title, pageWidth / 2, 25, { align: 'center' });
  
  // Add subtitle if provided
  let startY = 32;
  if (subtitle) {
    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);
    doc.text(subtitle, pageWidth / 2, 32, { align: 'center' });
    startY = 38;
  }
  
  // Add timestamp
  doc.setFontSize(8);
  doc.setTextColor(120, 120, 120);
  const timestamp = new Date().toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Addis_Ababa'
  });
  doc.text(`Generated: ${timestamp}`, pageWidth / 2, startY + 3, { align: 'center' });
  
  // Prepare table data
  const headers = columns.map(col => col.header);
  const rows = data.map(row => 
    columns.map(col => {
      const value = row[col.key];
      if (value === null || value === undefined) return '—';
      return String(value);
    })
  );
  
  // Add table
  autoTable(doc, {
    head: [headers],
    body: rows,
    startY: startY + 8,
    theme: 'striped',
    headStyles: {
      fillColor: headerColor,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 9,
      halign: 'left'
    },
    bodyStyles: {
      fontSize: 8,
      textColor: [40, 40, 40]
    },
    alternateRowStyles: {
      fillColor: [245, 245, 245]
    },
    columnStyles: columns.reduce((acc, col, idx) => {
      if (col.width && col.width !== 'auto') {
        acc[idx] = { cellWidth: col.width };
      }
      return acc;
    }, {} as Record<number, any>),
    margin: { top: 10, bottom: 15, left: 10, right: 10 },
    didDrawPage: (data) => {
      // Add page footer
      const pageNumber = `Page ${data.pageNumber}`;
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 120);
      
      if (footerText) {
        doc.text(footerText, 10, pageHeight - 8);
      }
      
      doc.text(
        pageNumber,
        pageWidth - 10,
        pageHeight - 8,
        { align: 'right' }
      );
    }
  });
  
  // Save the PDF
  doc.save(filename);
}

/**
 * Quick export for simple tables - just provide headers and data
 */
export function quickExportToPDF(
  title: string,
  headers: string[],
  data: (string | number | null | undefined)[][],
  filename?: string
): void {
  const columns: PDFColumn[] = headers.map((header, idx) => ({
    header,
    key: String(idx)
  }));
  
  const dataObjects = data.map(row => {
    const obj: Record<string, any> = {};
    row.forEach((cell, idx) => {
      obj[String(idx)] = cell;
    });
    return obj;
  });
  
  exportTableToPDF({
    title,
    columns,
    data: dataObjects,
    filename
  });
}
