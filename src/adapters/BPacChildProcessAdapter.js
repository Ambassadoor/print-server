import { spawn } from 'child_process';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { logger } from '../utils/logger.js';
import { config } from '../config/config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * BPac adapter using child process bridge to C# console app
 * Avoids edge-js marshalling issues by using stdin/stdout JSON communication
 */
export class BPacChildProcessAdapter {
  constructor() {
    this.bridgePath = join(__dirname, '../../bridge/bin/Release/net8.0/BPacBridge.exe');
    this.process = null;
    this.commandQueue = [];
    this.currentCommand = null;
  }

  /**
   * Initialize the adapter by spawning the C# bridge process
   */
  async initialize() {
    try {
      logger.debug('Spawning BPacBridge process', { path: this.bridgePath });
      
      this.process = spawn(this.bridgePath, [], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      });

      this.process.on('error', (error) => {
        logger.error('BPacBridge process error', { error: error.message });
      });

      this.process.on('exit', (code) => {
        logger.warn('BPacBridge process exited', { code });
        this.process = null;
      });

      // Handle stdout - each line is a JSON response
      let buffer = '';
      this.process.stdout.on('data', (data) => {
        buffer += data.toString();
        const lines = buffer.split('\n');
        
        // Process complete lines
        for (let i = 0; i < lines.length - 1; i++) {
          const line = lines[i].trim();
          if (line) {
            this._handleResponse(line);
          }
        }
        
        // Keep the last incomplete line in buffer
        buffer = lines[lines.length - 1];
      });

      // Handle stderr
      this.process.stderr.on('data', (data) => {
        logger.error('BPacBridge stderr', { error: data.toString() });
      });

      logger.info('BPacChildProcessAdapter initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize BPacChildProcessAdapter', { error: error.message });
      throw new Error(`BPacChildProcessAdapter initialization failed: ${error.message}`);
    }
  }

  /**
   * Handle response from C# bridge
   */
  _handleResponse(line) {
    try {
      const response = JSON.parse(line);
      
      if (this.currentCommand) {
        const { resolve, reject } = this.currentCommand;
        
        if (response.success === false && response.error) {
          reject(new Error(response.error));
        } else {
          resolve(response);
        }
        
        this.currentCommand = null;
        
        // Process next command in queue
        if (this.commandQueue.length > 0) {
          const next = this.commandQueue.shift();
          this._sendCommand(next);
        }
      }
    } catch (error) {
      logger.error('Failed to parse bridge response', { error: error.message, line });
    }
  }

  /**
   * Send command to C# bridge
   */
  _sendCommand({ command, resolve, reject }) {
    if (!this.process || this.process.killed) {
      reject(new Error('Bridge process not available'));
      return;
    }

    this.currentCommand = { resolve, reject };
    
    const json = JSON.stringify(command) + '\n';
    logger.debug('Sending command to bridge', { action: command.action });
    
    this.process.stdin.write(json, (error) => {
      if (error) {
        logger.error('Failed to write to bridge stdin', { error: error.message });
        reject(error);
        this.currentCommand = null;
      }
    });
  }

  /**
   * Execute command with queueing
   */
  async _executeCommand(command) {
    return new Promise((resolve, reject) => {
      const cmd = { command, resolve, reject };
      
      if (this.currentCommand === null) {
        this._sendCommand(cmd);
      } else {
        this.commandQueue.push(cmd);
      }
    });
  }

  /**
   * Get list of installed Brother printers
   */
  async getPrinters() {
    try {
      logger.debug('Getting installed printers via bridge');
      
      const result = await this._executeCommand({ action: 'getPrinters' });
      
      logger.info('Bridge getPrinters result', {
        totalFound: result.totalFound,
        printerCount: result.printers?.length
      });

      if (!result.printers || !Array.isArray(result.printers)) {
        logger.warn('getPrinters returned invalid result', { result });
        return [];
      }

      return result.printers;
    } catch (error) {
      logger.error('Failed to get printers', { error: error.message });
      return [];
    }
  }

  /**
   * Check if a specific printer is online
   */
  async isPrinterOnline(printerName) {
    try {
      logger.debug('Checking printer status via bridge', { printer: printerName });
      
      // Get all printers and find the specific one
      const printers = await this.getPrinters();
      const printer = printers.find(p => p.name === printerName);
      
      if (!printer) {
        logger.warn('Printer not found', { printer: printerName });
        return false;
      }
      
      return printer.online === true;
    } catch (error) {
      logger.error('Failed to check printer status', { error: error.message, printer: printerName });
      return false;
    }
  }

  /**
   * Print a label
   */
  async print(options) {
    const { template, data = {}, printer, copies = 1 } = options;
    const templatePath = join(config.templateDir, template);

    logger.info('BPac Print via bridge', { template, printer, copies });

    try {
      const result = await this._executeCommand({
        action: 'print',
        templatePath,
        data,
        printer: printer || config.defaultPrinter,
        copies
      });

      return result;
    } catch (error) {
      logger.error('Print operation error', { error: error.message, template });
      return {
        success: false,
        message: `Print failed: ${error.message}`,
      };
    }
  }

  /**
   * Generate preview image
   */
  async preview(options) {
    const { template, data = {} } = options;
    const templatePath = join(config.templateDir, template);

    logger.info('BPac Preview via bridge', { template });

    try {
      const result = await this._executeCommand({
        action: 'preview',
        templatePath,
        data
      });

      return result;
    } catch (error) {
      logger.error('Preview operation error', { error: error.message, template });
      return {
        success: false,
        message: `Preview failed: ${error.message}`,
      };
    }
  }

  /**
   * Export label to file
   */
  async export(options) {
    const { template, data = {}, format, outputPath } = options;
    const templatePath = join(config.templateDir, template);

    logger.info('BPac Export via bridge', { template, format, outputPath });

    try {
      const result = await this._executeCommand({
        action: 'export',
        templatePath,
        data,
        format: format.toUpperCase(),
        outputPath
      });

      return result;
    } catch (error) {
      logger.error('Export operation error', { error: error.message, template });
      return {
        success: false,
        message: `Export failed: ${error.message}`,
      };
    }
  }

  /**
   * Get list of available templates
   */
  async getTemplates() {
    try {
      const { readdir } = await import('fs/promises');
      const files = await readdir(config.templateDir);
      const templates = files.filter(file => file.endsWith('.lbx') || file.endsWith('.lbl'));
      logger.debug('Templates found', { count: templates.length });
      return templates;
    } catch (error) {
      logger.error('Failed to read template directory', { error: error.message });
      return [];
    }
  }

  /**
   * Validate data for template
   */
  async validateData(template, data) {
    // Basic validation
    if (!data || Object.keys(data).length === 0) {
      return {
        valid: false,
        errors: ['No data provided'],
      };
    }

    // Could be enhanced to check template for required fields
    return {
      valid: true,
      template,
      fieldsValidated: Object.keys(data).length,
    };
  }

  /**
   * Cleanup on shutdown
   */
  async cleanup() {
    if (this.process && !this.process.killed) {
      logger.debug('Closing BPacBridge process');
      this.process.stdin.end();
      this.process.kill();
    }
  }
}
