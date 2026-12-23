{
  description = "Development and local package checks for pi-peanut";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      forSystems = nixpkgs.lib.genAttrs [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
        "x86_64-darwin"
      ];
      project = forSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          node = pkgs.nodejs_24;
          deps = pkgs.importNpmLock.buildNodeModules {
            npmRoot = ./.;
            nodejs = node;
            derivationArgs.npmFlags = [ "--ignore-scripts" ];
          };
          tools = [
            node
          ]
          ++ (with pkgs; [
            git
            ripgrep
            oxlint
            prettier
            nixfmt
            actionlint
            shellcheck
          ]);
          build =
            name: command:
            pkgs.runCommand "pi-peanut-${name}"
              {
                nativeBuildInputs = tools;
              }
              ''
                export HOME="$TMPDIR/home" npm_config_offline=true
                mkdir -p "$HOME" "$out"
                cp -R ${./.} source
                chmod -R u+w source
                cd source
                ln -s ${deps}/node_modules node_modules
                export PATH="$PWD/node_modules/.bin:$PATH"
                ${command}
              '';
          package = build "package" ''
            # npm pack needs a real node_modules directory to find bundled dependencies.
            unlink node_modules
            mkdir node_modules
            cp -R ${deps}/node_modules/pi-goal-x node_modules/
            npm pack --ignore-scripts --pack-destination "$out"
          '';
          checks = {
            test = build "test" "npm test";
            typecheck = build "typecheck" "npm run check";
            lint = build "lint" ''
              oxlint --deny-warnings index.ts src test scripts
              actionlint .github/workflows/*.yml
              shellcheck scripts/*.sh
            '';
            format = build "format" ''
              nixfmt --check flake.nix
              prettier --check index.ts src test scripts/*.mjs tsconfig.json package.json .github/workflows/*.yml
            '';
            package-check = build "package-check" "bash scripts/check-package.sh ${package}/*.tgz";
          };
        in
        {
          inherit checks;
          packages = checks // {
            inherit node package;
            default = package;
          };
          shell = pkgs.mkShellNoCC {
            packages = tools;
            shellHook = ''
              if [ ! -e node_modules ] || [[ $(readlink node_modules) == /nix/store/*/node_modules ]]; then
                ln -sfn ${deps}/node_modules node_modules
              else
                echo 'Using existing node_modules; move it aside and re-enter for Nix-managed dependencies.' >&2
              fi
              export PATH="$PWD/node_modules/.bin:$PATH"
            '';
          };
        }
      );
    in
    {
      packages = forSystems (s: project.${s}.packages);
      checks = forSystems (s: project.${s}.checks);
      devShells = forSystems (s: {
        default = project.${s}.shell;
      });
    };
}
