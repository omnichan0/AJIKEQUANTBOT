{ pkgs }: {
  deps = [
    pkgs.aria
    pkgs.nodejs_24
    pkgs.python3
    pkgs.python311Packages.pip
    pkgs.gcc
    pkgs.gnumake
    pkgs.cmake
    pkgs.go
    pkgs.ruby
    pkgs.php
    pkgs.curl
    pkgs.wget
    pkgs.jq
    pkgs.git
    pkgs.openssl
    pkgs.nmap
  ];
}
