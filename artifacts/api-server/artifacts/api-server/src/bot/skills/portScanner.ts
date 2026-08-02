// Import required modules
import * as childProcess from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// Define the PortScanner class
class PortScanner {
  private target: string;
  private threads: number;
  private openPorts: string[] = [];

  constructor(target: string, threads: number) {
    this.target = target;
    this.threads = parseInt(threads);
  }

  // Method to scan ports
  public async scanPorts(): Promise<void> {
    // Create a queue to hold ports to be scanned
    const portQueue: number[] = Array.from({ length: 65536 }, (_, i) => i + 1);

    // Create a pool of worker threads
    const workerPool: Worker[] = [];
    for (let i = 0; i < this.threads; i++) {
      workerPool.push(new Worker(this.target, portQueue, this.openPorts));
    }

    // Start the worker threads
    for (const worker of workerPool) {
      worker.start();
    }

    // Wait for all worker threads to finish
    await Promise.all(workerPool.map((worker) => worker.finish()));
  }

  // Method to perform an advanced scan
  public async advancedScan(): Promise<void> {
    // Create a directory to store scan results
    const targetDir = path.join(os.tmpdir(), this.target);
    if (fs.existsSync(targetDir)) {
      fs.rmdirSync(targetDir, { recursive: true });
    }
    fs.mkdirSync(targetDir);

    // Perform an advanced scan on each open port
    for (const port of this.openPorts) {
      try {
        const nmapCommand = `nmap -A -T4 -Pn -p${port} ${this.target} -oN ${path.join(targetDir, `Port-${port}-scan`)}`;
        const output = childProcess.execSync(nmapCommand).toString();
        console.log(output);
      } catch (error) {
        console.error(`Error scanning port ${port}: ${error.message}`);
      }
    }
  }
}

// Define the Worker class
class Worker {
  private target: string;
  private portQueue: number[];
  private openPorts: string[];

  constructor(target: string, portQueue: number[], openPorts: string[]) {
    this.target = target;
    this.portQueue = portQueue;
    this.openPorts = openPorts;
  }

  // Method to start the worker thread
  public start(): void {
    // Create a new thread to scan ports
    const thread = new Promise<void>((resolve) => {
      const socket = require('net').createServer();
      socket.on('connection', (connection) => {
        connection.on('error', () => {
          connection.destroy();
        });
      });

      // Scan ports in the queue
      while (this.portQueue.length > 0) {
        const port = this.portQueue.shift();
        if (port) {
          try {
            const connection = require('net').createConnection(port, this.target);
            connection.on('connect', () => {
              console.log(`Port ${port} is open`);
              this.openPorts.push(port.toString());
              connection.destroy();
            });
            connection.on('error', () => {
              connection.destroy();
            });
          } catch (error) {
            // Ignore errors
          }
        }
      }

      // Resolve the promise when the thread finishes
      resolve();
    });

    // Return the promise
    return thread;
  }

  // Method to wait for the worker thread to finish
  public async finish(): Promise<void> {
    // Wait for the thread to finish
    await this.start();
  }
}

// Export the main function
export async function main(target: string, threads: string): Promise<void> {
  try {
    // Create a new PortScanner instance
    const portScanner = new PortScanner(target, threads);

    // Scan ports
    await portScanner.scanPorts();

    // Perform an advanced scan
    await portScanner.advancedScan();
  } catch (error) {
    console.error(`Error: ${error.message}`);
  }
}
